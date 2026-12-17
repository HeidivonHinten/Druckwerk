'use strict';
/* Lokaler Server (nur Heimnetz) – Hauptweg ohne USB/SD am Handy:
   G-Code/Modelle am PC herunterladen, auf SD-Karte kopieren oder
   in der App an Drucker/Home Assistant weiterreichen.
   Diese Datei hat zwei Rollen:
   1) In der App: eigener Server-Reiter (#/server, v2.4.5)
      inkl. QR-Code der
      Server-Adresse (eigene kleine QR-Erzeugung, keine Library,
      kein CDN; QR enthält nur die Adresse, nie die PIN).
   2) Im PC-Browser: echte Desktop-Weboberfläche (Seitenleiste,
      Bibliothek/Favoriten/G-Code/Drucker/Generator/Upload),
      ausgeliefert von LocalHttpServer unter /web/server.js.
      Sie startet nur, wenn die Server-Seite das Element
      #srv-web-app bzw. #srv-login enthält – in der App nie.
   Standardmäßig AUS: kein Dienst, kein Autostart, kein WakeLock,
   kein Polling, solange Nutzer den Server hier nicht ausdrücklich
   einschaltet (schwache Handys bleiben unbelastet).
   Wahrheit für Einstellungen/Status ist Java (ServerStore über die
   Bridge), damit Dienst/BootReceiver ohne WebView arbeiten. Die PIN
   geht nur an die Bridge (Hash + Keystore in Java), wird nie
   gespeichert, nie angezeigt und nie exportiert. Tokens tauchen
   weder hier noch in der Weboberfläche auf.
   Hooks für den Koordinator stehen im Bericht; hier wird nur
   window.Android.server* benutzt, wenn vorhanden. */

/* ---------- Reine Logik (Node-testbar) ---------- */

var SERVER_PORT = 8765;

function defaultServerSettings() {
  return {
    enabled: false,
    pinProtection: true,
    allowUpload: false,
    bootStart: false,
    wifiOnly: true,
    networkMode: 'wifi',
    allowHotspot: false,
    wakeLock: false,
    lowBatteryStop: false,
    autoOffHours: 0,
    lowBatteryPercent: 20,
    port: SERVER_PORT
  };
}

function normalizeServerSettings(raw) {
  var s = defaultServerSettings();
  raw = raw || {};
  ['enabled', 'pinProtection', 'allowUpload', 'bootStart', 'wifiOnly',
   'allowHotspot', 'wakeLock', 'lowBatteryStop'].forEach(function (key) {
    if (typeof raw[key] === 'boolean') s[key] = raw[key];
  });
  /* Netzwerkmodus: WLAN (Standard) / Hotspot / beides. Eine
     Wahrheit – allowHotspot und wifiOnly werden abgeleitet.
     Migration: altes wifiOnly=false hieß „auch andere Netze“. */
  if (raw.networkMode === 'hotspot' || raw.networkMode === 'both' ||
      raw.networkMode === 'wifi') {
    s.networkMode = raw.networkMode;
  } else if (typeof raw.allowHotspot === 'boolean') {
    s.networkMode = raw.allowHotspot ? 'both' : 'wifi';
  } else if (raw.wifiOnly === false) {
    s.networkMode = 'both';
  }
  /* PIN ist Pflicht: alte Einstellung „aus“ wird nicht mehr
     übernommen. Ohne gesetzte PIN startet der Server nicht. */
  s.pinProtection = true;
  s.allowHotspot = s.networkMode !== 'wifi';
  s.wifiOnly = s.networkMode === 'wifi';
  var hours = parseInt(raw.autoOffHours, 10);
  s.autoOffHours = [1, 4, 12].indexOf(hours) >= 0 ? hours : 0;
  var percent = parseInt(raw.lowBatteryPercent, 10);
  s.lowBatteryPercent = isNaN(percent) ? 20
    : Math.max(5, Math.min(50, percent));
  s.port = SERVER_PORT;
  return s;
}

function normalizeServerConfig(raw) {
  raw = raw || {};
  return {
    ok: raw.ok !== false,
    error: raw.error || '',
    settings: normalizeServerSettings(raw.settings),
    hasPin: !!raw.hasPin,
    running: !!raw.running,
    state: raw.state || 'aus',
    address: raw.address || '',
    url: raw.url || '',
    message: raw.message || '',
    startedAt: raw.startedAt || 0,
    batteryExemption: !!raw.batteryExemption,
    notificationsAllowed: !!raw.notificationsAllowed,
    pendingImports: raw.pendingImports || 0,
    networkKind: raw.networkKind || ''
  };
}

function serverPinFormatError(pin) {
  pin = String(pin || '');
  if (pin.length < 6 || pin.length > 10) {
    return 'Die PIN braucht 6 bis 10 Ziffern.';
  }
  if (!/^\d+$/.test(pin)) return 'Die PIN darf nur aus Ziffern bestehen.';
  var allSame = pin.split('').every(function (c) { return c === pin[0]; });
  var asc = true, desc = true;
  for (var i = 1; i < pin.length; i++) {
    if (Number(pin[i]) !== Number(pin[i - 1]) + 1) asc = false;
    if (Number(pin[i]) !== Number(pin[i - 1]) - 1) desc = false;
  }
  if (allSame || asc || desc) {
    return 'Diese PIN ist zu leicht zu erraten (z. B. 0000 oder 1234). ' +
      'Bitte eine andere wählen.';
  }
  return null;
}

function validatePinChange(oldPin, newPin, repeatPin, hasPin) {
  if (hasPin && !String(oldPin || '')) {
    return 'Zum Ändern bitte die alte PIN eingeben.';
  }
  var format = serverPinFormatError(newPin);
  if (format) return format;
  if (String(newPin || '') !== String(repeatPin || '')) {
    return 'Die neue PIN und die Wiederholung stimmen nicht überein.';
  }
  return null;
}

/* Nur private Netze für Sync-Adressen (Java prüft zusätzlich).
   Erlaubt 10/8, 172.16/12, 192.168/16, 169.254/16, ::1/fe80. */
function syncIsPrivateAddress(address) {
  var host = String(address || '').trim()
    .replace(/^https?:\/\//i, '').split('/')[0]
    .replace(/^\[(.*)\](:\d+)?$/, '$1')
    .replace(/:\d+$/, '').toLowerCase();
  if (host === 'localhost' || host === '::1' ||
      host.indexOf('fe80:') === 0) return true;
  var m = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (!m) return false;
  var a = Number(m[1]), b = Number(m[2]);
  return a === 10 || (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) || (a === 169 && b === 254) ||
    a === 127;
}
function syncProgressPercent(done, total) {
  total = Number(total) || 0;
  if (total <= 0) return 0;
  return Math.max(0, Math.min(100,
    Math.round((Number(done) || 0) * 100 / total)));
}

/* Klarer Status für die Einstellungen: aus / an / wartet / Fehler,
   mit Adresse und „seit wann“. */
function serverStatusText(config, now) {
  config = normalizeServerConfig(config);
  var since = '';
  if (config.startedAt) {
    var minutes = Math.max(0,
      Math.round(((now || Date.now()) - config.startedAt) / 60000));
    since = minutes < 1 ? 'gerade gestartet'
      : minutes < 60 ? 'läuft seit ' + minutes + ' Min.'
      : 'läuft seit ' + Math.floor(minutes / 60) + ' Std. ' +
        (minutes % 60) + ' Min.';
  }
  if (!config.settings.enabled && !config.running) {
    return { label: 'Aus', detail: 'Der Server ist aus. Kein Dienst, ' +
      'kein Autostart, keine Last fürs Handy.', since: '' };
  }
  if (config.state === 'laeuft' && config.url) {
    return { label: 'An', detail: config.url, since: since };
  }
  if (config.state === 'wartet') {
    return { label: 'An (wartet)', detail: config.message ||
      'Wartet auf WLAN/Heimnetz.', since: since };
  }
  if (config.state === 'fehler') {
    return { label: 'Fehler', detail: config.message ||
      'Server konnte nicht starten.', since: since };
  }
  return { label: config.running ? 'An' : 'Aus',
    detail: config.message || '', since: since };
}

var SERVER_WEAK_PHONE_HINT =
  'Auf schwachen Handys kann der Server Akku und Wärme kosten, ' +
  'solange er läuft. Empfehlung: nur bei Bedarf einschalten und ' +
  'danach wieder aus. Android/Xiaomi kann Hintergrunddienste ' +
  'trotzdem beenden – dann einfach hier erneut einschalten.';

var SERVER_LIMITS = [
  'Nur Heimnetz, VPN oder eigener Hotspot: Die Adresse gilt ' +
    'nur im eigenen WLAN bzw. im Hotspot-Netz deines Handys. ' +
    'Nicht ins Internet freigeben (kein Port-Forwarding) – der ' +
    'Server weist öffentliche Adressen ohnehin ab.',
  'Hotspot unterwegs (nur wenn du „Auch über Hotspot/mobile ' +
    'Daten erlauben“ einschaltest, Standard aus): Kann mobiles ' +
    'Datenvolumen verbrauchen, besonders bei großen Dateien ' +
    'und Uploads. PIN bleibt Pflicht – ohne PIN-Schutz kann ' +
    'jeder im Hotspot-Netz mitlesen. Danach Server und Hotspot ' +
    'wieder ausschalten.',
  'Die Web-Seite ist unverschlüsselt (HTTP). Die PIN geht nur ' +
    'im eigenen WLAN/Hotspot über die Luft; fremde WLANs sind ' +
    'kein Ort für diesen Server.',
  'Android/Xiaomi kann den Hintergrunddienst beenden. Für ' +
    'Autostart ggf. in den Xiaomi-Einstellungen unter ' +
    '„Autostart“ DruckWerk erlauben und die ' +
    'Akku-Optimierung-Ausnahme unten anfragen (nur wenn du willst).',
  'Akkuverbrauch: Solange der Server an ist, hält die ' +
    'Benachrichtigung ihn wach. Auto-Aus unten hilft; auf ' +
    'schwachen Handys am besten nur bei Bedarf einschalten.',
  'Druckstart über die Web-Oberfläche gibt es bewusst nicht. ' +
    'Ein Druck startet nur in der App, mit Bestätigung.',
  'Upload ist standardmäßig aus (nur lesend). Hochgeladene ' +
    'Dateien (max. 64 MB, nur STL/3MF/G-Code) landen im Ordner ' +
    '„Importiert“ und werden nie ausgeführt.'
];

/* Weg ohne USB/SD, kurz in den Einstellungen gezeigt. Ehrlich:
   herunterladen geht am PC, Druckstart nur in der App. */
var SERVER_NO_USB_STEPS = [
  'Im Server-Reiter einschalten (PIN festlegen, falls noch keine da ist).',
  'Am PC/Tablet im selben WLAN die Adresse öffnen oder den ' +
    'QR-Code hier mit der Kamera scannen – dann PIN eingeben. ' +
    'Unterwegs ohne WLAN: Hotspot am Handy einschalten, Laptop ' +
    'mit dem Hotspot verbinden und hier „Auch über Hotspot/' +
    'mobile Daten erlauben“ einschalten – dann gilt die ' +
    'Hotspot-Adresse mit QR-Code.',
  '„Letzte G-Codes“ steht oben: G-Code herunterladen und am PC ' +
    'auf die SD-Karte kopieren. Modelle (STL/3MF) gehen genauso.',
  'Alternativ in der App an Drucker/Home Assistant weiterreichen ' +
    '(Cloud/LAN/HA wie sonst). Druckstart über die Web-Seite gibt ' +
    'es bewusst nicht – nur in der App, mit Bestätigung.'
];

/* ---------- QR-Code (eigene kleine Implementierung) ----------
   Byte-Modus, Fehlerkorrektur M, Versionen 1–10 (bis 213 Byte,
   für http://IP:8765/ reichlich). Keine Library, kein CDN,
   offline. Gegen eine Referenz-Implementierung geprüft
   (tests/test_server.js enthält einen festen Vektor). */
var QR_ECC_PER_BLOCK_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
var QR_NUM_BLOCKS_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
var QR_ALIGN_POS = [[], [6, 18], [6, 22], [6, 26], [6, 30],
  [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50]];

function qrRawModules(ver) {
  var result = (16 * ver + 128) * ver + 64;
  if (ver >= 2) {
    var numAlign = Math.floor(ver / 7) + 2;
    result -= (25 * numAlign - 10) * numAlign - 55;
    if (ver >= 7) result -= 36;
  }
  return result;
}
function qrDataCodewords(ver) {
  return Math.floor(qrRawModules(ver) / 8) -
    QR_ECC_PER_BLOCK_M[ver] * QR_NUM_BLOCKS_M[ver];
}
function qrUtf8Bytes(s) {
  var out = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.codePointAt(i);
    if (c > 0xffff) i++;
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63),
        0x80 | (c & 63));
    } else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63),
        0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    }
  }
  return out;
}
function qrRsMultiply(x, y) {
  var z = 0;
  for (var i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d);
    if (((y >>> i) & 1) !== 0) z ^= x;
  }
  return z & 0xff;
}
function qrRsDivisor(degree) {
  var result = [];
  for (var i = 0; i < degree - 1; i++) result.push(0);
  result.push(1);
  var root = 1;
  for (var j = 0; j < degree; j++) {
    for (var k = 0; k < result.length; k++) {
      result[k] = qrRsMultiply(result[k], root);
      if (k + 1 < result.length) result[k] ^= result[k + 1];
    }
    root = qrRsMultiply(root, 0x02);
  }
  return result;
}
function qrRsRemainder(data, divisor) {
  var result = divisor.map(function () { return 0; });
  data.forEach(function (b) {
    var factor = b ^ result.shift();
    result.push(0);
    divisor.forEach(function (coef, i) {
      result[i] ^= qrRsMultiply(coef, factor);
    });
  });
  return result;
}
function qrGetBit(x, i) { return ((x >>> i) & 1) !== 0; }
function qrMaskBit(mask, x, y) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (x + y) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return (x * y) % 2 + (x * y) % 3 === 0;
    case 6: return ((x * y) % 2 + (x * y) % 3) % 2 === 0;
    case 7: return ((x + y) % 2 + (x * y) % 3) % 2 === 0;
  }
  return false;
}

/* QR-Matrix erzeugen. Liefert {version,size,mask,modules} mit
   modules[y][x] = true (dunkel), oder null (leer/zu lang).
   forceMask nur für Tests. */
function qrEncodeMatrix(text, forceMask) {
  text = String(text || '');
  if (!text) return null;
  var bytes = qrUtf8Bytes(text);
  var ver = 0;
  for (var v = 1; v <= 10; v++) {
    if (4 + (v <= 9 ? 8 : 16) + bytes.length * 8 <=
        qrDataCodewords(v) * 8) { ver = v; break; }
  }
  if (!ver) return null;
  var bits = [];
  var push = function (val, len) {
    for (var i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1);
  };
  push(0x4, 4); /* Byte-Modus */
  push(bytes.length, ver <= 9 ? 8 : 16);
  bytes.forEach(function (b) { push(b, 8); });
  var capacityBits = qrDataCodewords(ver) * 8;
  push(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8) bits.push(0);
  for (var pad = 0xec; bits.length < capacityBits;
       pad ^= 0xec ^ 0x11) push(pad, 8);
  var data = [];
  for (var di = 0; di < bits.length; di += 8) {
    var byte = 0;
    for (var dj = 0; dj < 8; dj++) byte = (byte << 1) | bits[di + dj];
    data.push(byte);
  }
  /* Blöcke + Fehlerkorrektur, dann verschränkt ausgeben. */
  var eccLen = QR_ECC_PER_BLOCK_M[ver];
  var numBlocks = QR_NUM_BLOCKS_M[ver];
  var totalCodewords = Math.floor(qrRawModules(ver) / 8);
  var shortBlockLen = Math.floor(totalCodewords / numBlocks);
  var longBlocks = totalCodewords % numBlocks;
  var divisor = qrRsDivisor(eccLen);
  var blocks = [];
  var k = 0;
  for (var bi = 0; bi < numBlocks; bi++) {
    var datLen = shortBlockLen - eccLen +
      (bi >= numBlocks - longBlocks ? 1 : 0);
    var block = data.slice(k, k + datLen);
    k += datLen;
    var ecc = qrRsRemainder(block, divisor);
    if (bi < numBlocks - longBlocks) block.push(0);
    blocks.push(block.concat(ecc));
  }
  var codewords = [];
  for (var ci = 0; ci < blocks[0].length; ci++) {
    blocks.forEach(function (block, blockIndex) {
      if (ci !== shortBlockLen - eccLen ||
          blockIndex >= numBlocks - longBlocks) {
        codewords.push(block[ci]);
      }
    });
  }
  var size = ver * 4 + 17;
  var modules = [];
  var isFunction = [];
  for (var my = 0; my < size; my++) {
    modules.push(new Array(size).fill(false));
    isFunction.push(new Array(size).fill(false));
  }
  var setFunction = function (x, y, value) {
    if (x >= 0 && x < size && y >= 0 && y < size) {
      modules[y][x] = !!value;
      isFunction[y][x] = true;
    }
  };
  for (var ti = 0; ti < size; ti++) {
    setFunction(6, ti, ti % 2 === 0);
    setFunction(ti, 6, ti % 2 === 0);
  }
  var finder = function (cx, cy) {
    for (var dy = -4; dy <= 4; dy++) {
      for (var dx = -4; dx <= 4; dx++) {
        var dist = Math.max(Math.abs(dx), Math.abs(dy));
        setFunction(cx + dx, cy + dy, dist !== 2 && dist !== 4);
      }
    }
  };
  finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
  var align = QR_ALIGN_POS[ver - 1];
  align.forEach(function (ay, ai) {
    align.forEach(function (ax, aj) {
      var corner = (ai === 0 && aj === 0) ||
        (ai === 0 && aj === align.length - 1) ||
        (ai === align.length - 1 && aj === 0);
      if (corner) return;
      for (var dy = -2; dy <= 2; dy++) {
        for (var dx = -2; dx <= 2; dx++) {
          setFunction(ax + dx, ay + dy,
            Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
        }
      }
    });
  });
  var drawFormat = function (mask) {
    var formatData = mask; /* M hat Formatbits 0 */
    var rem = formatData;
    for (var i = 0; i < 10; i++) {
      rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    }
    var formatBits = ((formatData << 10) | rem) ^ 0x5412;
    for (var a = 0; a <= 5; a++) setFunction(8, a, qrGetBit(formatBits, a));
    setFunction(8, 7, qrGetBit(formatBits, 6));
    setFunction(8, 8, qrGetBit(formatBits, 7));
    setFunction(7, 8, qrGetBit(formatBits, 8));
    for (var b = 9; b < 15; b++) {
      setFunction(14 - b, 8, qrGetBit(formatBits, b));
    }
    for (var c = 0; c < 8; c++) {
      setFunction(size - 1 - c, 8, qrGetBit(formatBits, c));
    }
    for (var d = 8; d < 15; d++) {
      setFunction(8, size - 15 + d, qrGetBit(formatBits, d));
    }
    setFunction(8, size - 8, true);
  };
  drawFormat(0);
  if (ver >= 7) {
    var versionRem = ver;
    for (var vi = 0; vi < 12; vi++) {
      versionRem = (versionRem << 1) ^
        ((versionRem >>> 11) * 0x1f25);
    }
    var versionBits = (ver << 12) | versionRem;
    for (var vj = 0; vj < 18; vj++) {
      var bit = qrGetBit(versionBits, vj);
      setFunction(size - 11 + vj % 3, Math.floor(vj / 3), bit);
      setFunction(Math.floor(vj / 3), size - 11 + vj % 3, bit);
    }
  }
  var placeData = function (mask) {
    var index = 0;
    var totalBits = codewords.length * 8;
    for (var right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (var vert = 0; vert < size; vert++) {
        for (var j = 0; j < 2; j++) {
          var x = right - j;
          var upward = ((right + 1) & 2) === 0;
          var y = upward ? size - 1 - vert : vert;
          if (!isFunction[y][x]) {
            var bit = index < totalBits
              ? qrGetBit(codewords[index >>> 3], 7 - (index & 7))
              : false;
            if (qrMaskBit(mask, x, y)) bit = !bit;
            modules[y][x] = bit;
            index++;
          }
        }
      }
    }
  };
  /* Maske mit kleinster Strafe (Läufe, 2×2-Blöcke, Balance). */
  var penalty = function () {
    var score = 0, x, y, run, last;
    for (y = 0; y < size; y++) {
      run = 1; last = modules[y][0];
      for (x = 1; x < size; x++) {
        if (modules[y][x] === last) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1; last = modules[y][x];
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (x = 0; x < size; x++) {
      run = 1; last = modules[0][x];
      for (y = 1; y < size; y++) {
        if (modules[y][x] === last) run++;
        else {
          if (run >= 5) score += 3 + (run - 5);
          run = 1; last = modules[y][x];
        }
      }
      if (run >= 5) score += 3 + (run - 5);
    }
    for (y = 0; y < size - 1; y++) {
      for (x = 0; x < size - 1; x++) {
        var cell = modules[y][x];
        if (cell === modules[y][x + 1] &&
            cell === modules[y + 1][x] &&
            cell === modules[y + 1][x + 1]) score += 3;
      }
    }
    var dark = 0;
    modules.forEach(function (row) {
      row.forEach(function (cell) { if (cell) dark++; });
    });
    var total = size * size;
    var per = Math.abs(dark * 20 - total * 10);
    var balance = Math.floor((per + total - 1) / total) - 1;
    if (balance > 0) score += balance * 10;
    return score;
  };
  var masks = typeof forceMask === 'number'
    ? [forceMask] : [0, 1, 2, 3, 4, 5, 6, 7];
  var bestMask = masks[0];
  var bestScore = Infinity;
  var bestModules = null;
  masks.forEach(function (mask) {
    placeData(mask);
    drawFormat(mask);
    var score = penalty();
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = modules.map(function (row) { return row.slice(); });
    }
  });
  return { version: ver, size: size, mask: bestMask,
    modules: bestModules };
}

/* Nur die reine Server-Adresse in den QR: http://Host:Port/ ohne
   Pfad, Query, Zugangsdaten – eine PIN kann so nie im QR landen.
   Liefert '' bei allem anderen. */
function serverQrUrl(config) {
  var url = config && config.url ? String(config.url) : '';
  var match = /^http:\/\/([A-Za-z0-9.-]+|\[[0-9A-Fa-f:]+\]):(\d{1,5})\/?$/
    .exec(url.trim());
  if (!match) return '';
  return 'http://' + match[1] + ':' + match[2] + '/';
}

/* QR als Inline-SVG mit Ruhezone. Immer schwarz auf weiß, damit
   er auch im Dunkel-Design sicher scannbar bleibt. */
function qrSvg(text, px) {
  var qr = qrEncodeMatrix(text);
  if (!qr) return '';
  px = px || 220;
  var quiet = 4;
  var total = qr.size + quiet * 2;
  var path = '';
  qr.modules.forEach(function (row, y) {
    row.forEach(function (cell, x) {
      if (cell) {
        path += 'M' + (x + quiet) + ' ' + (y + quiet) + 'h1v1h-1z';
      }
    });
  });
  return '<svg class="srv-qr" width="' + px + '" height="' + px +
    '" viewBox="0 0 ' + total + ' ' + total + '" role="img" ' +
    'aria-label="QR-Code mit der Server-Adresse">' +
    '<rect width="' + total + '" height="' + total +
    '" fill="#ffffff"/><path d="' + path + '" fill="#000000"/></svg>';
}

/* Bibliotheks-Metadaten für die Web-Ansicht spiegeln (nur
   Allowlist: Name/Ordner/Tags/Notiz/Favorit + G-Code-Meta aus dem
   Verlauf, keine Tokens, keine Pfade). extra optional:
   {favFiles:[], favFolders:[], history:[]} aus app.js/library.js. */
function buildLibraryMeta(files, folders, metaMap, extra) {
  folders = folders || [];
  metaMap = metaMap || {};
  extra = extra || {};
  var favFiles = {};
  (Array.isArray(extra.favFiles) ? extra.favFiles : [])
    .forEach(function (key) { favFiles[String(key)] = 1; });
  var favBundled = Object.keys(favFiles).filter(function (key) {
    return key.indexOf('models/') === 0;
  }).slice(0, 200);
  var favFolders = (Array.isArray(extra.favFolders)
    ? extra.favFolders : []).map(function (key) {
      key = String(key);
      if (key.indexOf('myfolder:') === 0) {
        var folder = folders.filter(function (x) {
          return 'myfolder:' + x.id === key;
        })[0];
        return folder ? folder.name : '';
      }
      return key; /* gebündeltes Projekt, z. B. "wand-rack" */
    }).filter(Boolean).slice(0, 100);
  /* G-Code-Meta aus dem Druck-Verlauf: neuester Eintrag je
     Dateiname gewinnt. Nur Anzeige-Felder, kein gcodePath. */
  var gcodeByName = {};
  (Array.isArray(extra.history) ? extra.history : [])
    .forEach(function (entry) {
      if (!entry || !entry.fileName) return;
      var name = String(entry.fileName).split(/[\\/]/).pop();
      if (!/\.(gcode|gco)$/i.test(name)) return;
      var ts = Number(entry.ts) || 0;
      if (gcodeByName[name] && gcodeByName[name].ts >= ts) return;
      gcodeByName[name] = {
        name: name,
        printer: String(entry.printer || '').slice(0, 60),
        material: String(entry.material || '').slice(0, 30),
        estTimeSec: Number(entry.estTimeSec) > 0
          ? Number(entry.estTimeSec) : 0,
        filamentG: Number(entry.filamentG) > 0
          ? Number(entry.filamentG) : 0,
        ts: ts
      };
    });
  var sync = null;
  if (extra.sync) {
    sync = {};
    ['meta', 'settings', 'profile'].forEach(function (kind) {
      var holder = extra.sync[kind];
      if (holder && holder.data !== undefined) {
        sync[kind] = {
          data: syncSanitize(holder.data),
          updatedAt: Number(holder.updatedAt) || 0
        };
      }
    });
  }
  return {
    sync: sync,
    files: (files || []).filter(function (f) {
      return f && f.internalName;
    }).map(function (f) {
      var folder = folders.filter(function (x) {
        return x.id === f.folderId;
      })[0];
      var meta = metaMap['my:' + f.id] || {};
      return {
        internalName: f.internalName,
        name: f.name || '',
        folder: folder ? folder.name : 'Importiert',
        tags: Array.isArray(meta.tags) ? meta.tags.slice(0, 12) : [],
        note: meta.note || '',
        favorite: !!favFiles['my:' + f.id]
      };
    }),
    favorites: { bundled: favBundled, folders: favFolders },
    gcodes: Object.keys(gcodeByName).map(function (name) {
      return gcodeByName[name];
    }).sort(function (a, b) { return b.ts - a.ts; }).slice(0, 100)
  };
}

/* Web-Uploads in die Bibliothek übernehmen (Ordner „Importiert“).
   deps injizierbar für Tests; in der App kommen sie aus library.js. */
function drainPendingServerImports(deps) {
  deps = deps || {};
  var pending = deps.pending || [];
  var files = (deps.files || []).slice();
  var known = {};
  files.forEach(function (f) { known[f.internalName] = 1; });
  var added = [];
  pending.forEach(function (entry) {
    if (!entry || !entry.internalName || known[entry.internalName]) {
      return;
    }
    var file = {
      id: entry.id,
      name: entry.name,
      format: entry.format,
      size: entry.size,
      folderId: null,
      internalName: entry.internalName,
      importedAt: entry.importedAt || Date.now()
    };
    files.push(file);
    added.push(file);
    known[entry.internalName] = 1;
  });
  return { files: files, added: added };
}


/* ---------- Lokaler Sync Handy/Tablet/PC (Protokoll v1) ----------
   Manifest/Diff/Plan rein und testbar. Regeln: kein stilles
   Löschen/Überschreiben, Konflikte standardmäßig überspringen,
   Secret-Felder nie syncen, nur private Netze + PIN (Java). */

var SYNC_SECRET_KEY_RE = /token|passw|secret|api[_-]?key|authorization|cookie|credential|private[_-]?key|session|(^|_)pin($|_)|pincode/i;
function syncSanitize(value) {
  if (Array.isArray(value)) return value.map(syncSanitize);
  if (value && typeof value === 'object') {
    var out = {};
    Object.keys(value).forEach(function (key) {
      if (SYNC_SECRET_KEY_RE.test(key)) return;
      out[key] = syncSanitize(value[key]);
    });
    return out;
  }
  return value;
}
function syncValidateManifest(manifest) {
  if (!manifest || !Array.isArray(manifest.entries) ||
      (manifest.kind && manifest.kind !== 'sync-manifest')) {
    return 'Kein gültiger DruckWerk-Sync-Stand.';
  }
  if (Number(manifest.version) > 1) {
    return 'Sync-Stand ist zu neu – bitte beide Geräte ' +
      'aktualisieren.';
  }
  return null;
}
/* Fremdes Manifest (Desktop alt/neu, Handy) kanonisch machen:
   name=Basename, rel/folder, ID klein ohne Standard-Ordner,
   gcode-Kind aus Endung, settings/meta-ID, updatedAt ms,
   favorite/tags/note aus meta oder Top-Level. */
function syncCanonicalFolder(kind, folder) {
  var f = String(folder || '').trim();
  var low = f.toLowerCase();
  if (kind === 'file' && low === 'importiert') return '';
  if (kind === 'gcode' && (low === 'gesliceter g-code' ||
      low === 'g-code' || low === 'gcode')) return '';
  return f;
}
function syncNormalizeEntry(entry) {
  if (!entry || !entry.kind) return null;
  var kind = String(entry.kind);
  var kinds = ['file', 'gcode', 'folder', 'favorite', 'meta',
    'settings', 'profile'];
  if (kinds.indexOf(kind) < 0) return null;
  var out = Object.assign({}, entry);
  out.updatedAt = Number(entry.updatedAtMs) ||
    (typeof entry.updatedAt === 'number' ? entry.updatedAt
      : Date.parse(entry.updatedAt || '') || 0);
  out.deleted = entry.deleted === true;
  if (kind === 'file' || kind === 'gcode') {
    var rawPath = String(entry.path || entry.rel ||
      entry.name || '').replace(/\\/g, '/');
    var parts = rawPath.split('/').filter(function (x) {
      return x && x !== '.' && x !== '..';
    });
    if (!parts.length) return null;
    var name = parts[parts.length - 1];
    if (/\.(gcode|gco|bgcode)$/i.test(name)) kind = 'gcode';
    else if (kind === 'gcode') kind = 'file';
    var folder = String(entry.folder ||
      (entry.meta && entry.meta.folder) ||
      parts.slice(0, -1).join('/') || '');
    var canon = syncCanonicalFolder(kind, folder);
    out.kind = kind;
    out.name = name;
    out.folder = folder;
    out.rel = canon ? canon + '/' + name : name;
    out.path = rawPath;
    out.id = kind + ':' + (canon ? canon.toLowerCase() + '/' : '') +
      name.toLowerCase();
    var em = entry.meta || {};
    out.meta = {
      folder: folder,
      tags: Array.isArray(entry.tags) ? entry.tags
        : (Array.isArray(em.tags) ? em.tags : []),
      note: typeof entry.notes === 'string' ? entry.notes
        : (em.note || ''),
      favorite: !!(entry.favorite || em.favorite)
    };
    out.favorite = out.meta.favorite;
    out.tags = out.meta.tags;
    out.notes = out.meta.note;
  } else if (kind === 'settings' || kind === 'meta') {
    out.id = kind + ':druckwerk';
  } else if (kind === 'profile') {
    out.id = (entry.id && /:druckwerk$/.test(entry.id)) ||
      entry.name === 'Slicer-Profile'
      ? 'profile:druckwerk'
      : 'profile:' + String(entry.name || '').toLowerCase();
  } else {
    out.id = kind + ':' +
      String(entry.name || '').toLowerCase();
    if (out.data === undefined && kind === 'folder') {
      out.data = { name: entry.name };
    }
  }
  return out;
}
function syncNormalizeManifest(manifest) {
  if (!manifest || !Array.isArray(manifest.entries)) return manifest;
  var seen = {};
  var entries = [];
  manifest.entries.forEach(function (entry) {
    var clean = syncNormalizeEntry(entry);
    if (!clean || seen[clean.id]) return;
    seen[clean.id] = 1;
    entries.push(clean);
  });
  return Object.assign({}, manifest, {
    kind: 'sync-manifest', entries: entries
  });
}
function syncEntryMap(manifest) {
  var map = {};
  ((manifest && manifest.entries) || []).forEach(function (entry) {
    if (entry && entry.id && entry.kind) map[entry.id] = entry;
  });
  return map;
}
/* Unterschiede: same | onlyLocal | onlyRemote | conflict.
   deleted:true wird nie als Löschen übernommen, sondern als
   Konflikt mit Standard „überspringen“ gezeigt. */
function syncDiff(localManifest, remoteManifest) {
  var localError = syncValidateManifest(localManifest);
  var remoteError = syncValidateManifest(remoteManifest);
  if (localError || remoteError) {
    return { error: localError || remoteError, items: [] };
  }
  var local = syncEntryMap(syncNormalizeManifest(localManifest));
  var remote = syncEntryMap(syncNormalizeManifest(remoteManifest));
  var ids = {};
  Object.keys(local).forEach(function (id) { ids[id] = 1; });
  Object.keys(remote).forEach(function (id) { ids[id] = 1; });
  var items = Object.keys(ids).sort().map(function (id) {
    var l = local[id] || null;
    var r = remote[id] || null;
    var status;
    if (l && r) {
      status = (l.hash && r.hash && l.hash === r.hash &&
        !l.deleted && !r.deleted) ? 'same' : 'conflict';
    } else {
      status = l ? 'onlyLocal' : 'onlyRemote';
      if ((l && l.deleted) || (r && r.deleted)) status = 'conflict';
    }
    return {
      id: id,
      kind: (r || l).kind,
      name: (r || l).name || id,
      folder: (r || l).folder || '',
      status: status,
      local: l,
      remote: r,
      defaultDirection: status === 'onlyRemote' ? 'pull'
        : status === 'onlyLocal' ? 'push' : '',
      defaultAction: status === 'onlyRemote' ||
        status === 'onlyLocal' ? 'add' : 'skip'
    };
  });
  return { error: null, items: items };
}
/* choices: {id:{direction,action,include}} – Konflikt ohne
   ausdrückliche Wahl bleibt übersprungen. */
function syncPlan(diff, choices) {
  choices = choices || {};
  var items = [];
  ((diff && diff.items) || []).forEach(function (item) {
    if (item.status === 'same') return;
    var choice = choices[item.id] || {};
    var direction = choice.direction || item.defaultDirection;
    var action = choice.action || item.defaultAction;
    if (choice.include === false) action = 'skip';
    if (item.status === 'conflict' &&
        ['keepBoth', 'overwrite', 'skip'].indexOf(action) < 0) {
      action = 'skip';
    }
    if (!direction || action === 'skip') return;
    var source = direction === 'pull' ? item.remote : item.local;
    var target = direction === 'pull' ? item.local : item.remote;
    if (!source) return;
    var planItem = {
      direction: direction,
      action: action,
      id: item.id,
      kind: item.kind,
      name: source.name || item.name,
      rel: source.rel || '',
      folder: source.folder || item.folder || '',
      hash: source.hash || '',
      targetHash: target ? (target.hash || '') : '',
      size: Number(source.size) || 0,
      updatedAt: Number(source.updatedAt) || 0,
      localInternalName: item.local
        ? (item.local.internalName || '') : '',
      meta: source.meta ? syncSanitize(source.meta) : null
    };
    if (source.data !== undefined) {
      planItem.data = syncSanitize(source.data);
    }
    if (target && target.internalName && direction === 'push') {
      planItem.remoteInternalName = target.internalName;
    }
    items.push(planItem);
  });
  return { items: items };
}
function syncDiffSummary(diff) {
  var summary = { same: 0, onlyLocal: 0, onlyRemote: 0,
    conflict: 0 };
  ((diff && diff.items) || []).forEach(function (item) {
    if (summary[item.status] !== undefined) summary[item.status]++;
  });
  return summary;
}
/* Eingehende Metadaten zusammenführen: Ordner/Favoriten/Tags/
   Notizen vereinigen, nichts löschen. data = meta.data aus
   dem Manifest {folders,favFiles,favFolders,fileMeta}. */
function syncMergeMeta(local, remoteData) {
  local = local || {};
  var remote = syncSanitize(remoteData || {});
  var folders = (local.folders || []).slice();
  var folderIds = {};
  var folderNames = {};
  folders.forEach(function (f) {
    folderIds[f.id] = 1;
    folderNames[String(f.name || '').toLowerCase()] = f;
  });
  (remote.folders || []).forEach(function (f) {
    if (!f || !f.name) return;
    if (f.id && folderIds[f.id]) return;
    if (folderNames[String(f.name).toLowerCase()]) return;
    folders.push({ id: f.id || ('sync-' + folders.length),
      name: String(f.name).slice(0, 80) });
  });
  function union(a, b) {
    var seen = {};
    return (a || []).concat(b || []).filter(function (value) {
      var key = String(value);
      if (seen[key]) return false;
      seen[key] = 1;
      return true;
    });
  }
  var fileMeta = {};
  Object.keys(local.fileMeta || {}).forEach(function (key) {
    fileMeta[key] = local.fileMeta[key];
  });
  Object.keys(remote.fileMeta || {}).forEach(function (key) {
    var incoming = remote.fileMeta[key] || {};
    var existing = fileMeta[key] || { tags: [], note: '' };
    fileMeta[key] = {
      tags: union(existing.tags || [], incoming.tags || [])
        .slice(0, 12),
      note: existing.note || incoming.note || ''
    };
  });
  return {
    folders: folders,
    favFiles: union(local.favFiles, remote.favFiles),
    favFolders: union(local.favFolders, remote.favFolders),
    fileMeta: fileMeta
  };
}

/* ---------- Bridge-Zugriff (nur wenn verdrahtet) ---------- */

var srvMemoryConfig = null;
var srvRerender = null;
var srvNotice = '';

function srvBridge() {
  return (typeof window !== 'undefined' && window.Android &&
    window.Android.serverConfig) ? window.Android : null;
}

function srvEsc(s) {
  if (typeof esc === 'function') return esc(s);
  return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;',
      "'": '&#39;' }[c];
  });
}

function srvConfig() {
  var bridge = srvBridge();
  if (bridge) {
    try {
      srvMemoryConfig = normalizeServerConfig(
        JSON.parse(bridge.serverConfig()));
      return srvMemoryConfig;
    } catch (e) { /* unten ehrlich anzeigen */ }
  }
  if (!srvMemoryConfig) {
    srvMemoryConfig = normalizeServerConfig({});
  }
  return srvMemoryConfig;
}

function srvApplyResult(json) {
  try {
    srvMemoryConfig = normalizeServerConfig(JSON.parse(json));
    if (srvMemoryConfig.error) srvNotice = srvMemoryConfig.error;
    return srvMemoryConfig;
  } catch (e) {
    srvNotice = 'Antwort der App konnte nicht gelesen werden.';
    return srvConfig();
  }
}

function srvSaveSettings(patch) {
  var config = srvConfig();
  var settings = normalizeServerSettings(
    Object.assign({}, config.settings, patch || {}));
  var bridge = srvBridge();
  if (!bridge || !bridge.serverSaveSettings) {
    srvMemoryConfig = normalizeServerConfig(
      Object.assign({}, config, { settings: settings }));
    srvNotice = 'Android-Brücke für den Server ist noch nicht ' +
      'verbunden – Änderung ist nicht gespeichert.';
    return srvMemoryConfig;
  }
  return srvApplyResult(bridge.serverSaveSettings(
    JSON.stringify(settings)));
}

/* ---------- Server-Reiter (eigene Ansicht, v2.4.5) ---------- */

function srvToggle(id, label, checked, disabled) {
  return '<label class="gp-toggle"><input type="checkbox" id="' + id +
    '"' + (checked ? ' checked' : '') + (disabled ? ' disabled' : '') +
    '> ' + label + '</label>';
}

function srvSelect(id, label, options, value) {
  return '<div class="field"><label for="' + id + '">' + label +
    '</label><select id="' + id + '">' + options.map(function (o) {
      return '<option value="' + srvEsc(o[0]) + '"' +
        (String(o[0]) === String(value) ? ' selected' : '') + '>' +
        srvEsc(o[1]) + '</option>';
    }).join('') + '</select></div>';
}

function renderServerSettings(config) {
  config = config ? normalizeServerConfig(config) : srvConfig();
  var s = config.settings;
  var status = serverStatusText(config);
  var bridgeMissing = !srvBridge();
  var html = '<section class="printer-card" id="server-settings">' +
    '<h2>🌐 Server · eigene Modellbibliothek</h2>' +
    '<p class="small-note"><strong>Hauptweg ohne USB/SD am ' +
    'Handy:</strong> Bibliothek und letzte G-Codes am PC im ' +
    'eigenen WLAN herunterladen, auf SD-Karte kopieren – oder ' +
    'in der App an Drucker/Home Assistant weiterreichen. Dazu ' +
    'Eigene Modellbibliothek im Verbindungsnetz (Heimnetz, Hotspot oder VPN): suchen, Ordner, Favoriten, herunterladen und hochladen – keine fremde Cloud. Dazu Drucker-Status über Home Assistant, ' +
    'Teile-Generator und optional Upload am PC. ' +
    '<strong>Standardmäßig aus</strong> – ohne Einschalten läuft ' +
    'kein Dienst und kein Autostart, schwache Handys bleiben ' +
    'unbelastet. <strong>PIN ist immer Pflicht</strong> – ohne ' +
    'gesetzte PIN startet der Server nicht.</p>';

  if (bridgeMissing) {
    html += '<p class="warn-text"><strong>Hinweis:</strong> ' +
      'Android-Brücke für den Server ist noch nicht verbunden.</p>';
  }
  if (srvNotice) {
    html += '<p class="warn-text">' + srvEsc(srvNotice) + '</p>';
  }

  /* Großer Ein/Aus-Schalter zuerst, dann Status/Adresse. */
  var serverOn = !!(s.enabled || config.running);
  html += '<div class="actions server-power-row">' +
    (serverOn
      ? '<button class="btn danger server-power" id="srv-stop" ' +
        'aria-pressed="true">Server stoppen</button>'
      : '<button class="btn primary server-power" id="srv-start" ' +
        'aria-pressed="false">Server einschalten</button>') +
    '</div>' +
    '<p class="small-note" style="text-align:center">' +
    (serverOn
      ? 'Server ist an – antippen zum Ausschalten.'
      : 'Server ist aus – antippen zum Einschalten.') + '</p>';

  /* Status klar sichtbar: aus/an/wartet, Adresse, Netz, seit wann. */
  html += '<div class="info" style="margin-top:8px">' +
    '<div class="row"><span class="k">Status</span>' +
    '<span class="v"><strong>' + srvEsc(status.label) +
    '</strong></span></div>' +
    '<div class="row"><span class="k">Adresse</span>' +
    '<span class="v">' + (config.url
      ? srvEsc(config.url)
      : '— (Adresse:' + SERVER_PORT + ', sobald er läuft)') +
    '</span></div>' +
    (config.networkKind
      ? '<div class="row"><span class="k">Netz</span>' +
        '<span class="v">' + srvEsc(
          config.networkKind === 'hotspot' ? 'Hotspot'
          : config.networkKind === 'wifi' ? 'WLAN (Heimnetz)'
          : config.networkKind === 'ethernet' ? 'Kabelnetz'
          : config.networkKind === 'vpn' ? 'VPN' : 'Heimnetz') +
        '</span></div>'
      : '') +
    (status.since
      ? '<div class="row"><span class="k">Laufzeit</span>' +
        '<span class="v">' + srvEsc(status.since) + '</span></div>'
      : '') +
    (config.message
      ? '<div class="row"><span class="k">Meldung</span>' +
        '<span class="v">' + srvEsc(config.message) + '</span></div>'
      : '') +
    (config.pendingImports
      ? '<div class="row"><span class="k">Web-Uploads</span>' +
        '<span class="v">' + config.pendingImports +
        ' warten auf Übernahme in „Importiert“</span></div>'
      : '') +
    '</div>' +
    '<div class="actions">' +
    '<button class="btn" id="srv-refresh">Status ' +
    'aktualisieren</button></div>';

  /* QR-Code der Adresse: am PC/Tablet scannen statt tippen.
     Enthält nur die Adresse, keine PIN. */
  var qrUrl = serverQrUrl(config);
  if (qrUrl && config.running) {
    html += '<div class="info" style="margin-top:8px;text-align:' +
      'center">' + qrSvg(qrUrl, 280) +
      '<p class="small-note"><strong>' + srvEsc(qrUrl) +
      '</strong><br>Mit der Kamera von PC/Tablet (oder einem ' +
      'zweiten Handy) scannen statt tippen. Der QR-Code enthält ' +
      'nur die Adresse, <strong>keine PIN</strong> – die PIN ' +
      'gibst du danach im Browser ein.</p></div>';
  } else if (s.enabled || config.running) {
    html += '<p class="small-note">Sobald der Server im ' +
      'eingestellten Netz (WLAN/Hotspot) läuft, erscheint hier ' +
      'ein QR-Code mit der Adresse zum Scannen am PC/Tablet.</p>';
  } else {
    html += '<p class="small-note">Nach dem Einschalten erscheint ' +
      'hier ein QR-Code mit der Adresse – am PC/Tablet scannen ' +
      'statt die Adresse zu tippen.</p>';
  }

  /* Schritt für Schritt, kurz direkt in der Ansicht. */
  html += '<h3 class="ha-diag-title">Ohne USB/SD: so geht es</h3><ol>' +
    SERVER_NO_USB_STEPS.map(function (step) {
      return '<li class="small-note">' + srvEsc(step) + '</li>';
    }).join('') + '</ol>';

  /* PIN-Schutz */
  html += '<h3 class="ha-diag-title">PIN-Schutz</h3>' +
    srvToggle('srv-pin-protection',
      'PIN-Schutz (immer Pflicht, nicht abschaltbar)',
      true, true) +
    '<p class="small-note">' + (config.hasPin
      ? 'Eine PIN ist gesetzt. Sie wird nie angezeigt oder ' +
        'exportiert; Änderung nur mit alter PIN.'
      : 'Noch keine PIN gesetzt. Bitte erst eine PIN festlegen ' +
        '– ohne PIN startet der Server nicht.') + '</p>' +
    (config.hasPin
      ? '<div class="field"><label for="srv-pin-old">Alte PIN' +
        '</label><input type="password" id="srv-pin-old" ' +
        'inputmode="numeric" autocomplete="current-password" ' +
        'maxlength="10"></div>'
      : '') +
    '<div class="grid2">' +
    '<div class="field"><label for="srv-pin-new">' +
    (config.hasPin ? 'Neue PIN' : 'PIN festlegen') +
    ' (6–10 Ziffern)</label><input type="password" ' +
    'id="srv-pin-new" inputmode="numeric" ' +
    'autocomplete="new-password" maxlength="10"></div>' +
    '<div class="field"><label for="srv-pin-repeat">PIN ' +
    'wiederholen</label><input type="password" id="srv-pin-repeat" ' +
    'inputmode="numeric" autocomplete="new-password" ' +
    'maxlength="10"></div></div>' +
    '<div class="actions"><button class="btn" id="srv-pin-save">' +
    (config.hasPin ? 'PIN ändern' : 'PIN speichern') +
    '</button></div>';

  /* Verhalten / Selbst-Kümmern, alles Einstellungen */
  html += '<h3 class="ha-diag-title">Verhalten</h3>' +
    srvToggle('srv-allow-upload',
      'Upload vom PC erlauben (aus = nur lesend, Standard)',
      s.allowUpload) +
    srvToggle('srv-allow-hotspot',
      'Auch über Hotspot/mobile Daten erlauben (unterwegs ohne ' +
      'WLAN; Standard: aus)', s.allowHotspot) +
    srvSelect('srv-network-mode', 'Server läuft in',
      [['wifi', 'Nur WLAN (Heimnetz)'],
       ['hotspot', 'Nur Hotspot'],
       ['both', 'WLAN und Hotspot']], s.networkMode) +
    (s.allowHotspot
      ? '<p class="warn-text"><strong>Hotspot-Warnung:</strong> ' +
        'Kann mobiles Datenvolumen verbrauchen, besonders bei ' +
        'großen Dateien und Uploads. Nur im eigenen Hotspot-' +
        'Netz nutzen, nicht offen ins Internet freigeben. ' +
        'PIN bleibt immer Pflicht.' +
        ' Den Hotspot selbst schaltest du in den Android-' +
        'Einstellungen ein (Hotspot/Tethering), die App braucht ' +
        'dafür keine neue Berechtigung. Danach Server und ' +
        'Hotspot wieder ausschalten.</p>' +
        '<ol>' +
        '<li class="small-note">Hotspot am Handy einschalten ' +
        '(Android-Einstellungen → Hotspot/Tethering).</li>' +
        '<li class="small-note">Laptop mit dem Hotspot ' +
        'verbinden.</li>' +
        '<li class="small-note">Server hier einschalten – ' +
        'Adresse und QR-Code des Hotspot-Netzes erscheinen ' +
        'oben.</li>' +
        '<li class="small-note">Adresse/QR am Laptop öffnen, ' +
        'PIN eingeben, Dateien laden.</li>' +
        '<li class="small-note">Danach Server und Hotspot ' +
        'wieder ausschalten.</li></ol>'
      : '<p class="small-note">Unterwegs ohne WLAN? Schalter ' +
        'oben an: Dann läuft der Server auch über den Hotspot ' +
        'deines Handys (Laptop verbindet sich mit dem Hotspot). ' +
        'Standard ist aus, damit kein mobiles Datenvolumen ' +
        'draufgeht.</p>');

  /* Autostart/Akku/Auto-Aus: erweiterte Einstellungen,
     aufklappbar darunter (offen, wenn etwas davon an ist). */
  var advancedOpen = s.bootStart || s.wakeLock ||
    s.autoOffHours || s.lowBatteryStop;
  html += '<details class="slice-group" id="srv-advanced"' +
    (advancedOpen ? ' open' : '') + '>' +
    '<summary>Erweiterte Einstellungen</summary>' +
    '<p class="small-note">Autostart, Akku und Auto-Aus. ' +
    'Alles standardmäßig aus.</p>' +
    srvToggle('srv-boot-start',
      'Beim Handy-Start automatisch starten (Standard: aus)',
      s.bootStart) +
    srvToggle('srv-wake-lock',
      'Handy wach halten, solange der Server läuft (WakeLock, ' +
      'kostet Akku; Standard: aus)', s.wakeLock) +
    '<div class="grid2">' +
    srvSelect('srv-auto-off', 'Automatisch aus nach',
      [['0', 'Nie'], ['1', '1 Stunde'], ['4', '4 Stunden'],
       ['12', '12 Stunden']], s.autoOffHours) +
    srvSelect('srv-low-battery-percent', 'Akku-Schwelle',
      [['15', '15 %'], ['20', '20 %'], ['30', '30 %']],
      s.lowBatteryPercent) +
    '</div>' +
    srvToggle('srv-low-battery-stop',
      'Bei niedrigem Akku automatisch aus (nicht beim Laden)',
      s.lowBatteryStop) +
    '<p class="small-note">Solange der Server an ist, zeigt eine ' +
    'Benachrichtigung Adresse und Stopp-Knopf. Absturz oder ' +
    'Netzwechsel (WLAN ↔ Hotspot, neue IP) fängt der Dienst ' +
    'selbst ab (Neustart/Neu-Binden, Adresse und QR-Code ' +
    'aktualisieren sich). Benachrichtigungs-Berechtigung wird ' +
    'nur beim ' +
    'Einschalten angefragt.</p>' +
    '<div class="actions"><button class="btn" ' +
    'id="srv-battery-exemption">Akku-Optimierung-Ausnahme ' +
    'anfragen' + (config.batteryExemption
      ? ' (bereits erlaubt)' : '') + '</button></div>' +
    '<p class="small-note">Nur antippen, wenn du willst, dass ' +
    'Android den Server seltener beendet. Kostet ggf. Akku.</p>' +
    '</details>';

  /* Ehrliche Grenzen */
  html += '<h3 class="ha-diag-title">Grenzen (ehrlich)</h3><ul>' +
    SERVER_LIMITS.map(function (text) {
      return '<li class="small-note">' + srvEsc(text) + '</li>';
    }).join('') + '</ul>' +
    '<p class="small-note">' + srvEsc(SERVER_WEAK_PHONE_HINT) +
    '</p></section>';
  return html;
}

/* Eigene Ansicht „Server“ (Reiter im Seitenmenü, #/server):
   Kopfzeile sticky wie andere Ansichten (Menü-Knopf oben links),
   darunter die eine Server-Einstellung (keine doppelte Pflege
   in den Einstellungen). */

/* ---------- Sync-UI (Server → PC) ---------- */
var srvSyncState = {
  address: (function () {
    try {
      return typeof store !== 'undefined'
        ? String(store.get('syncLastAddress', '') || '') : '';
    } catch (e) { return ''; }
  })(),
  pinMemory: '', diff: null, localManifest: null,
  remoteManifest: null, notice: '', busy: false, progress: null
};
var srvSyncCallbacks = {};
var srvSyncSeq = 0;
function srvSyncRequest(method, args, callback) {
  var bridge = srvBridge();
  if (!bridge || !bridge[method]) {
    callback({ ok: false, error: 'Sync ist in dieser Umgebung ' +
      'nicht verfügbar (nur in der Android-App).' });
    return;
  }
  var id = 'sync' + (++srvSyncSeq) + '_' + Date.now().toString(36);
  srvSyncCallbacks[id] = callback;
  bridge[method].apply(bridge, [id].concat(args || []));
}
if (typeof window !== 'undefined') {
  window.__syncResult = function (id, json) {
    var cb = srvSyncCallbacks[id];
    delete srvSyncCallbacks[id];
    if (!cb) return;
    var data;
    try { data = JSON.parse(json); }
    catch (e) {
      data = { ok: false, error: 'Unlesbare Sync-Antwort.' };
    }
    cb(data);
  };
  window.__syncProgress = function (json) {
    try { srvSyncState.progress = JSON.parse(json); }
    catch (e) { return; }
    var bar = document.getElementById('sync-progress-bar');
    var text = document.getElementById('sync-progress-text');
    var p = srvSyncState.progress;
    var percent = syncProgressPercent(p.done, p.total);
    if (bar) bar.style.width = percent + '%';
    if (text) {
      text.textContent = percent + ' % · ' + p.done + ' von ' +
        p.total + ': ' + (p.label || '');
    }
  };
}
function srvSyncStamp(kind, data) {
  var text = JSON.stringify(syncSanitize(data || {}));
  var hash = 2166136261;
  for (var i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  var key = String(hash >>> 0) + ':' + text.length;
  var stamps = {};
  try {
    stamps = JSON.parse(localStorage.getItem(
      'druckwerk.syncStamps') || '{}') || {};
  } catch (e) { stamps = {}; }
  if (!stamps[kind] || stamps[kind].key !== key) {
    stamps[kind] = { key: key, updatedAt: Date.now() };
    try {
      localStorage.setItem('druckwerk.syncStamps',
        JSON.stringify(stamps));
    } catch (e) { /* egal */ }
  }
  return stamps[kind].updatedAt;
}
function srvSyncLocalData() {
  var meta = {
    folders: typeof myFolders === 'function' ? myFolders() : [],
    favFiles: [],
    favFolders: [],
    fileMeta: typeof fileMetaMap === 'function' ? fileMetaMap() : {}
  };
  var settings = {};
  var profile = {};
  try {
    if (typeof store !== 'undefined') {
      meta.favFiles = store.get('favFiles', []);
      meta.favFolders = store.get('favFolders', []);
      var favPrinters = store.get('favoritePrinters', []);
      settings = {
        appSettings: typeof appSettings === 'function'
          ? appSettings() : store.get('appSettings', {}),
        theme: store.get('theme', 'original'),
        uiMode: store.get('uiMode', 'einfach'),
        sort: store.get('sort', 'name'),
        view: store.get('view', 'list'),
        language: store.get('language', 'de'),
        menuGroups: store.get('menuGroups', {}),
        preferredSlicer: 'anycubic',
        favoritePrinters: (Array.isArray(favPrinters)
          ? favPrinters : []).filter(function (k) {
            return ['s1', 'k3v2', 'i3'].indexOf(k) >= 0;
          }),
        favoriteFilaments: store.get('favoriteFilaments', []),
        customFilaments: store.get('customFilaments', []),
        filamentSpools: store.get('filamentSpools', []),
        findLinks: store.get('findLinks', []),
        printerSettings: typeof printerSettings === 'function'
          ? printerSettings() : store.get('printerSettings', {})
      };
      profile = { sliceProfilesV15:
        store.get('sliceProfilesV15', null),
        customFilaments: store.get('customFilaments', []),
        favoriteFilaments: store.get('favoriteFilaments', []) };
    }
  } catch (e) { /* optionale Daten */ }
  return {
    meta: { data: syncSanitize(meta),
      updatedAt: srvSyncStamp('meta', meta) },
    settings: { data: syncSanitize(settings),
      updatedAt: srvSyncStamp('settings', settings) },
    profile: { data: syncSanitize(profile),
      updatedAt: srvSyncStamp('profile', profile) }
  };
}
function srvApplySyncData(kind, action, rawData, entryName) {
  var data = syncSanitize(rawData || {});
  if (kind === 'meta') {
    var local = {
      folders: typeof myFolders === 'function' ? myFolders() : [],
      favFiles: [], favFolders: [],
      fileMeta: typeof fileMetaMap === 'function'
        ? fileMetaMap() : {}
    };
    try {
      if (typeof store !== 'undefined') {
        local.favFiles = store.get('favFiles', []);
        local.favFolders = store.get('favFolders', []);
      }
    } catch (e) { /* egal */ }
    var merged = syncMergeMeta(local, data);
    if (typeof saveMyFolders === 'function') {
      saveMyFolders(merged.folders);
    }
    if (typeof saveFileMetaMap === 'function') {
      saveFileMetaMap(merged.fileMeta);
    }
    try {
      if (typeof favFiles !== 'undefined' && favFiles.clear) {
        favFiles.clear();
        merged.favFiles.forEach(function (k) { favFiles.add(k); });
      }
      if (typeof favFolders !== 'undefined' && favFolders.clear) {
        favFolders.clear();
        merged.favFolders.forEach(function (k) {
          favFolders.add(k);
        });
      }
      if (typeof saveFavs === 'function') saveFavs();
      else if (typeof store !== 'undefined') {
        store.set('favFiles', merged.favFiles);
        store.set('favFolders', merged.favFolders);
      }
    } catch (e) { /* Favoriten optional */ }
    return 'Metadaten zusammengeführt (nichts gelöscht).';
  }
  if (kind === 'folder') {
    var folderName = String((data && data.name) || entryName || '')
      .slice(0, 80);
    if (folderName && typeof myFolders === 'function' &&
        typeof saveMyFolders === 'function') {
      var existingFolders = myFolders();
      if (!existingFolders.some(function (f) {
        return String(f.name).toLowerCase() ===
          folderName.toLowerCase();
      })) {
        existingFolders.push({ id: 'sync-' +
          Date.now().toString(36), name: folderName });
        saveMyFolders(existingFolders);
      }
    }
    return 'Ordner übernommen (nichts gelöscht).';
  }
  if (kind === 'favorite') {
    var rel = String((data && data.rel) || entryName || '');
    if (rel && typeof fileMetaMap === 'function' &&
        typeof saveFileMetaMap === 'function') {
      var favMap = fileMetaMap();
      var prev = favMap['rel:' + rel] || { tags: [], note: '' };
      favMap['rel:' + rel] = {
        tags: Array.from(new Set((prev.tags || []).concat(
          Array.isArray(data.tags) ? data.tags : []))).slice(0, 12),
        note: prev.note || data.notes || data.note || '',
        favorite: !!data.favorite
      };
      saveFileMetaMap(favMap);
    }
    return 'Favorit/Tags/Notiz übernommen (nichts gelöscht).';
  }
  if (kind === 'settings') {
    if (action === 'keepBoth') {
      if (typeof store !== 'undefined') {
        store.set('syncImportedSettings', data);
      }
      return 'Andere Einstellungen als Kopie gemerkt, deine ' +
        'bleiben aktiv.';
    }
    try {
      if (data.appSettings &&
          typeof saveAppSettings === 'function') {
        saveAppSettings(data.appSettings);
      }
      if (data.theme && typeof setTheme === 'function') {
        setTheme(data.theme);
      }
      if (data.uiMode && typeof setUiMode === 'function') {
        setUiMode(data.uiMode);
      }
      /* Desktop-Einstellungen ohne Handy-Entsprechung als
         Import-Kopie merken statt still zu verwerfen. */
      if (typeof store !== 'undefined' &&
          (data.language || data.menuGroups || data.modelSort ||
           data.chosenSlicer || data.favoritePrinters)) {
        store.set('syncImportedDesktopSettings', data);
      }
      if (typeof store !== 'undefined') {
        if (data.sort) store.set('sort', data.sort);
        if (data.view) store.set('view', data.view);
        if (data.language) store.set('language', data.language);
        if (data.menuGroups) store.set('menuGroups', data.menuGroups);
        store.set('preferredSlicer', 'anycubic');
        if (Array.isArray(data.favoritePrinters)) {
          store.set('favoritePrinters',
            data.favoritePrinters.filter(function (k) {
              return ['s1', 'k3v2', 'i3'].indexOf(k) >= 0;
            }));
        }
        if (Array.isArray(data.favoriteFilaments)) {
          store.set('favoriteFilaments', data.favoriteFilaments);
        }
        if (Array.isArray(data.customFilaments)) {
          store.set('customFilaments', data.customFilaments);
        }
        if (Array.isArray(data.filamentSpools)) {
          store.set('filamentSpools', data.filamentSpools);
        }
        if (Array.isArray(data.findLinks)) {
          store.set('findLinks', data.findLinks);
        }
        if (data.printerSettings &&
            typeof data.printerSettings === 'object') {
          var cleanPrinters = {};
          ['s1', 'k3v2'].forEach(function (k) {
            if (data.printerSettings[k]) {
              cleanPrinters[k] = data.printerSettings[k];
            }
          });
          store.set('printerSettings', cleanPrinters);
        }
      }
    } catch (e) { /* Einstellungen optional */ }
    return 'Einstellungen übernommen.';
  }
  if (kind === 'profile') {
    if (action === 'keepBoth') {
      if (typeof store !== 'undefined') {
        store.set('syncImportedProfile', data);
      }
      return 'Andere Slicer-Profile als Kopie gemerkt, deine ' +
        'bleiben aktiv.';
    }
    if (data.sliceProfilesV15 && typeof store !== 'undefined') {
      store.set('sliceProfilesV15', data.sliceProfilesV15);
      if (Array.isArray(data.customFilaments)) {
        store.set('customFilaments', data.customFilaments);
      }
      if (Array.isArray(data.favoriteFilaments)) {
        store.set('favoriteFilaments', data.favoriteFilaments);
      }
      return 'Slicer-Profile übernommen.';
    }
    /* Desktop-Teilprofil: Format anders, als Kopie merken. */
    if (typeof store !== 'undefined') {
      var imported = store.get('syncImportedDesktopProfiles', {});
      imported[entryName || 'profil'] = data;
      store.set('syncImportedDesktopProfiles', imported);
    }
    return 'Desktop-Profil als Kopie gemerkt (Handy-Profile ' +
      'bleiben aktiv).';
  }
  return '';
}
function srvSyncCardHtml() {
  var diff = srvSyncState.diff;
  var html = '<section class="printer-card" id="sync-card">' +
    '<h2>🔄 Lokaler Sync (Handy/Tablet/PC)</h2>' +
    '<p class="small-note">Ohne fremde Cloud: nur eigenes ' +
    'WLAN/Hotspot, PIN des anderen Geräts Pflicht. Erst ' +
    'Vorschau, dann entscheidest du pro Konflikt: beide ' +
    'behalten, überschreiben oder überspringen. <strong>Es ' +
    'wird nie still gelöscht oder überschrieben.</strong> ' +
    'Am anderen Gerät Server einschalten; zum Senden dort ' +
    'auch Upload erlauben. Keine Tokens/PINs im Sync.</p>' +
    '<div class="field"><label for="sync-address">Adresse des ' +
    'anderen Geräts</label><input type="text" id="sync-address" ' +
    'inputmode="url" autocomplete="off" autocapitalize="off" ' +
    'placeholder="192.168.1.10:8765" value="' +
    srvEsc(srvSyncState.address) + '"></div>' +
    '<div class="field"><label for="sync-pin">PIN des anderen ' +
    'Geräts</label><input type="password" id="sync-pin" ' +
    'inputmode="numeric" autocomplete="off" ' +
    'placeholder="PIN (wird nicht gespeichert)"></div>' +
    '<div class="actions"><button class="btn primary" ' +
    'id="sync-check"' + (srvSyncState.busy ? ' disabled' : '') +
    '>Sync-Stand prüfen (Vorschau)</button>' +
    (srvSyncState.busy
      ? '<button class="btn danger" id="sync-cancel">' +
        'Abbrechen</button>' : '') + '</div>';
  if (srvSyncState.notice) {
    html += '<div class="send-status">' +
      srvEsc(srvSyncState.notice) + '</div>';
  }
  if (srvSyncState.busy) {
    html += '<div class="progress-wrap on">' +
      '<div class="progress-bar" id="sync-progress-bar" ' +
      'style="width:0%"></div></div>' +
      '<p class="small-note" id="sync-progress-text">Läuft …</p>';
  }
  if (diff && !diff.error) {
    var summary = syncDiffSummary(diff);
    html += '<h3 class="ha-diag-title">Vorschau der Unterschiede</h3>' +
      '<p class="small-note">Gleich: ' + summary.same +
      ' · Nur hier: ' + summary.onlyLocal +
      ' · Nur dort: ' + summary.onlyRemote +
      ' · Konflikte: ' + summary.conflict +
      '. Konflikte sind standardmäßig „überspringen“.</p>';
    var remote = srvSyncState.remoteManifest || {};
    var remoteWhen = remote.updatedAtMs || remote.updatedAt;
    var remoteWhenText = remoteWhen
      ? new Date(Number(remoteWhen) || remoteWhen)
          .toLocaleString('de-DE') : '';
    html += '<p class="small-note">Anderes Gerät: ' +
      srvEsc(remote.deviceName || 'unbekannt') +
      (remote.appVersion
        ? ' · DruckWerk ' + srvEsc(remote.appVersion)
        : ' · App-Version unbekannt (ältere Version)') +
      ' · Sync-Protokoll v' + srvEsc(remote.version || 1) +
      (remoteWhenText ? ' · Stand ' + srvEsc(remoteWhenText) : '') +
      '</p>';
    var diffItems = diff.items.filter(function (item) {
      return item.status !== 'same';
    });
    var shown = diffItems.slice(0, 200);
    if (diffItems.length > shown.length) {
      html += '<p class="warn">Es gibt ' + diffItems.length +
        ' Unterschiede, angezeigt werden die ersten ' +
        shown.length + '. Die übrigen ' +
        (diffItems.length - shown.length) +
        ' werden <strong>nicht</strong> übertragen, außer du ' +
        'hakst unten ausdrücklich an, dass auch sie mit sollen ' +
        '(Konflikte darunter bleiben immer übersprungen).</p>' +
        '<label class="gp-toggle"><input type="checkbox" ' +
        'id="sync-include-rest"> Auch die übrigen ' +
        (diffItems.length - shown.length) +
        ' neuen Einträge übertragen</label>';
    }
    if (!shown.length) {
      html += '<p class="small-note">✓ Alles gleich – nichts zu ' +
        'übertragen.</p>';
    }
    shown.forEach(function (item) {
      var statusText = item.status === 'onlyLocal'
        ? 'Nur hier → senden'
        : item.status === 'onlyRemote' ? 'Nur dort → holen'
        : 'Konflikt (beide geändert)';
      html += '<div class="field" data-sync-row="' +
        srvEsc(item.id) + '"><label>' + srvEsc(item.name) +
        ' <span class="meta">' + srvEsc(item.kind) +
        (item.folder ? ' · ' + srvEsc(item.folder) : '') +
        ' · ' + statusText + '</span></label>';
      if (item.status === 'conflict') {
        html += '<select data-sync-direction="' + srvEsc(item.id) +
          '"><option value="pull">Von dort holen</option>' +
          '<option value="push">Nach dort senden</option></select>' +
          '<select data-sync-action="' + srvEsc(item.id) + '">' +
          '<option value="skip" selected>Überspringen</option>' +
          '<option value="keepBoth">Beide behalten</option>' +
          '<option value="overwrite">Überschreiben</option>' +
          '</select>';
      } else {
        html += '<label class="gp-toggle"><input type="checkbox" ' +
          'data-sync-include="' + srvEsc(item.id) +
          '" checked> Übertragen</label>';
      }
      html += '</div>';
    });
    if (shown.length) {
      html += '<div class="actions"><button class="btn primary" ' +
        'id="sync-apply"' + (srvSyncState.busy ? ' disabled' : '') +
        '>Ausgewähltes übertragen …</button></div>';
    }
  }
  return html + '</section>';
}
function bindSrvSync(rerender) {
  var check = document.getElementById('sync-check');
  if (check) check.addEventListener('click', function () {
    var address = document.getElementById('sync-address').value;
    var pinEl = document.getElementById('sync-pin');
    srvSyncState.address = address.trim();
    srvSyncState.pinMemory = pinEl.value;
    pinEl.value = '';
    if (!syncIsPrivateAddress(srvSyncState.address)) {
      srvSyncState.pinMemory = '';
      srvSyncState.notice = 'Nur private Adressen im eigenen ' +
        'WLAN/Hotspot sind erlaubt (z. B. 192.168.…), keine ' +
        'Internet-Adressen.';
      rerender();
      return;
    }
    try {
      if (typeof store !== 'undefined') {
        /* Nur Adresse merken, niemals die PIN. */
        store.set('syncLastAddress', srvSyncState.address);
      }
    } catch (e) { /* egal */ }
    if (!srvSyncState.pinMemory) {
      srvSyncState.notice = 'PIN fehlt: Sync braucht immer die ' +
        'PIN des anderen Geräts.';
      rerender();
      return;
    }
    srvSyncState.busy = true;
    srvSyncState.notice = 'Prüfe Sync-Stand …';
    srvSyncState.diff = null;
    rerender();
    serverHousekeeping(true);
    srvSyncRequest('syncLocalManifest', [], function (localRes) {
      if (!localRes.ok) {
        srvSyncState.busy = false;
        srvSyncState.pinMemory = '';
        srvSyncState.notice = localRes.error || 'Lokaler Stand ' +
          'konnte nicht gelesen werden.';
        rerender();
        return;
      }
      srvSyncState.localManifest = localRes.manifest;
      srvSyncRequest('syncRemoteManifest',
        [srvSyncState.address, srvSyncState.pinMemory],
        function (remoteRes) {
          srvSyncState.busy = false;
          if (!remoteRes.ok) {
            srvSyncState.pinMemory = '';
            srvSyncState.notice = remoteRes.error ||
              'Anderes Gerät nicht erreichbar.';
            rerender();
            return;
          }
          srvSyncState.remoteManifest = remoteRes.manifest;
          srvSyncState.diff = syncDiff(
            srvSyncState.localManifest, remoteRes.manifest);
          srvSyncState.notice = srvSyncState.diff.error ||
            'Vorschau fertig. Nichts wurde übertragen.';
          rerender();
        });
    });
  });
  var cancel = document.getElementById('sync-cancel');
  if (cancel) cancel.addEventListener('click', function () {
    var bridge = srvBridge();
    if (bridge && bridge.syncCancel) bridge.syncCancel();
    srvSyncState.notice = 'Abbruch angefordert …';
  });
  var apply = document.getElementById('sync-apply');
  if (apply) apply.addEventListener('click', function () {
    var choices = {};
    document.querySelectorAll('[data-sync-include]').forEach(
      function (el) {
        choices[el.getAttribute('data-sync-include')] = {
          include: !!el.checked
        };
      });
    document.querySelectorAll('[data-sync-action]').forEach(
      function (el) {
        var id = el.getAttribute('data-sync-action');
        var dir = document.querySelector(
          '[data-sync-direction="' +
          id.replace(/\\/g, '\\\\').replace(/"/g, '\\"') +
          '"]');
        choices[id] = {
          direction: dir ? dir.value : 'pull',
          action: el.value
        };
      });
    var includeRestEl = document.getElementById(
      'sync-include-rest');
    if (!includeRestEl || !includeRestEl.checked) {
      var shownIds = {};
      srvSyncState.diff.items.filter(function (item) {
        return item.status !== 'same';
      }).slice(0, 200).forEach(function (item) {
        shownIds[item.id] = 1;
      });
      srvSyncState.diff.items.forEach(function (item) {
        if (item.status !== 'same' && !shownIds[item.id] &&
            !choices[item.id]) {
          choices[item.id] = { include: false };
        }
      });
    }
    var plan = syncPlan(srvSyncState.diff, choices);
    if (!plan.items.length) {
      srvSyncState.notice = 'Nichts ausgewählt – es wird nichts ' +
        'übertragen.';
      rerender();
      return;
    }
    var doApply = function () {
      srvSyncState.busy = true;
      srvSyncState.progress = { done: 0, total: plan.items.length,
        label: 'Start' };
      srvSyncState.notice = 'Übertrage ' + plan.items.length +
        ' Eintrag/Einträge …';
      rerender();
      srvSyncRequest('syncApply',
        [srvSyncState.address, srvSyncState.pinMemory,
         JSON.stringify(plan)], function (res) {
          srvSyncState.busy = false;
          srvSyncState.pinMemory = '';
          var notes = [];
          (res.pulledData || []).forEach(function (entry) {
            notes.push(srvApplySyncData(entry.kind, entry.action,
              entry.data, entry.name));
          });
          serverHousekeeping(true);
          /* Ordner/Tags/Notizen geholter Dateien übernehmen */
          (res.added || []).forEach(function (add) {
            if (!add.meta) return;
            var files = typeof myFiles === 'function'
              ? myFiles() : [];
            var file = files.filter(function (f) {
              return f.internalName === add.internalName;
            })[0];
            if (!file) return;
            var folderName = (add.meta && add.meta.folder) ||
              add.folder || '';
            if (folderName && folderName !== 'Importiert' &&
                typeof myFolders === 'function' &&
                typeof saveMyFolders === 'function' &&
                typeof saveMyFiles === 'function') {
              var folders = myFolders();
              var folder = folders.filter(function (f) {
                return String(f.name).toLowerCase() ===
                  String(folderName).toLowerCase();
              })[0];
              if (!folder) {
                folder = { id: 'sync-' + Date.now().toString(36) +
                  Math.floor(Math.random() * 1679616).toString(36),
                  name: String(folderName).slice(0, 80) };
                folders.push(folder);
                saveMyFolders(folders);
              }
              saveMyFiles(files.map(function (f) {
                return f.id === file.id
                  ? Object.assign({}, f, { folderId: folder.id })
                  : f;
              }));
            }
            var map = typeof fileMetaMap === 'function'
              ? fileMetaMap() : {};
            map['my:' + file.id] = {
              tags: add.meta.tags || [],
              note: add.meta.note || ''
            };
            if (typeof saveFileMetaMap === 'function') {
              saveFileMetaMap(map);
            }
          });
          srvSyncState.diff = null;
          srvSyncState.notice = res.ok
            ? '✓ Sync fertig: ' + (res.done || 0) +
              ' übertragen, ' + (res.skipped || 0) +
              ' übersprungen. ' + notes.join(' ')
            : 'Sync mit Hinweisen: ' + (res.done || 0) +
              ' übertragen. ' + (res.errors || []).join(' ') +
              ' ' + notes.join(' ');
          rerender();
        });
    };
    if (typeof showConfirm === 'function') {
      showConfirm({
        title: 'Sync übertragen?',
        bodyHtml: '<p>' + plan.items.length + ' Eintrag/Einträge ' +
          'werden übertragen. Überschrieben wird nur, wo du es ' +
          'in der Vorschau ausdrücklich gewählt hast. Gelöscht ' +
          'wird nichts.</p>',
        confirmLabel: 'Ja, übertragen',
        cancelLabel: 'Abbrechen',
        onConfirm: doApply
      });
    } else {
      doApply();
    }
  });
}

function renderServerPage(section) {
  if (typeof app === 'undefined' || !app) return;
  var tab = section === 'pc' ? 'pc' : 'handy';
  var tabs = '<div class="server-tabs" role="group" ' +
    'aria-label="Server: Handy oder PC">' +
    '<button type="button" data-nav="#/server/handy"' +
    (tab === 'handy' ? ' class="active" aria-current="page"' : '') +
    '>📱 Handy</button>' +
    '<button type="button" data-nav="#/server/pc"' +
    (tab === 'pc' ? ' class="active" aria-current="page"' : '') +
    '>🖥 PC</button></div>';
  var body;
  if (tab === 'pc') {
    body = '<section class="printer-card">' +
      '<h2>🖥 PC verbinden</h2>' +
      '<p class="small-note">Hier verbindest du DruckWerk auf ' +
      'dem PC mit diesem Handy. Der PC kann dann deine ' +
      'Bibliothek sehen, Dateien holen und hochladen – alles ' +
      'nur in deinem Heimnetz oder über deinen Hotspot.</p>' +
      '<ol>' +
      '<li class="small-note">Erst im Unterpunkt ' +
      '<strong>Handy</strong> den Server einschalten und eine ' +
      'PIN festlegen.</li>' +
      '<li class="small-note">Dort Adresse oder QR-Code ' +
      'ansehen.</li>' +
      '<li class="small-note">Am PC DruckWerk Desktop öffnen, ' +
      'Bereich <strong>Handy verbinden</strong>, Adresse und ' +
      'PIN eintragen (Handshake).</li>' +
      '<li class="small-note">Fertig: Bibliothek, Suche, ' +
      'Download und Upload gehen dann am PC.</li></ol>' +
      '<div class="actions"><button class="btn primary" ' +
      'data-nav="#/server/handy">Zum Handy-Server</button></div>' +
      '<h3 class="ha-diag-title">PC-Server</h3>' +
      '<p class="small-note">Umgekehrt geht es auch: In ' +
      'DruckWerk Desktop am PC den PC-Server einschalten ' +
      '(Bereich Server, standardmäßig aus, PIN Pflicht). ' +
      'Dann zeigt der PC seine Adresse und einen QR-Code, ' +
      'und du öffnest sie im Browser auf dem Handy. ' +
      'Einschalten kannst du den PC-Server nur am PC selbst, ' +
      'nicht von hier – so bleibt alles unter deiner ' +
      'Kontrolle.</p>' +
      '<p class="small-note">Unterwegs ohne WLAN: Handy-' +
      'Hotspot einschalten, Laptop damit verbinden, im ' +
      'Unterpunkt Handy „Auch über Hotspot/mobile Daten ' +
      'erlauben“ anmachen. Danach Server und Hotspot wieder ' +
      'ausschalten.</p></section>' + srvSyncCardHtml();
  } else {
    body = renderServerSettings();
  }
  app.innerHTML =
    '<header class="top"><div class="eyebrow">Server · v2.10.16</div>' +
    '<h1>Server</h1>' +
    '<div class="sub">Handy/PC verbinden: lokaler Server nur ' +
    'für dein Heimnetz oder deinen Hotspot – standardmäßig ' +
    'aus, PIN Pflicht.</div></header>' + tabs + body +
    '<p class="local-note">Server bleibt lokal · nichts geht ' +
    'ins Internet</p>';
  if (typeof bindCommon === 'function') bindCommon();
  if (tab === 'handy') {
    bindServerSettings(function () { renderServerPage('handy'); });
  } else {
    bindSrvSync(function () { renderServerPage('pc'); });
  }
}

/* Verweis-Karte für die Einstellungen: nur Status + Sprung in
   den Server-Reiter, keine eigenen Schalter mehr dort. */
function serverReferenceHtml(config) {
  config = config ? normalizeServerConfig(config) : srvConfig();
  var status = serverStatusText(config);
  return '<section class="printer-card" id="server-reference">' +
    '<h2>🌐 Server</h2>' +
    '<p class="small-note">Status: <strong>' +
    srvEsc(status.label) + '</strong>' +
    (config.url ? ' · ' + srvEsc(config.url) : '') +
    '. Der lokale Server hat jetzt einen eigenen Reiter im ' +
    'Seitenmenü – dort schaltest du ihn ein/aus, siehst Adresse ' +
    'und QR-Code und stellst PIN, Upload und Hotspot ein. ' +
    'Standardmäßig aus, PIN Pflicht.</p>' +
    '<div class="actions"><button class="btn primary" ' +
    'data-nav="#/server">Server öffnen …</button></div></section>';
}

function srvRerenderNow() {
  if (typeof srvRerender === 'function') srvRerender();
}

function srvEnableServer() {
  var config = srvConfig();
  if (!config.hasPin) {
    srvNotice = 'Erst eine PIN festlegen – PIN ist Pflicht, ' +
      'ohne PIN startet der Server nicht.';
    srvRerenderNow();
    return;
  }
  var doEnable = function () {
    srvNotice = '';
    if (!config.notificationsAllowed &&
        typeof window !== 'undefined' && window.Android &&
        window.Android.requestNotificationPermission) {
      window.Android.requestNotificationPermission();
    }
    srvSaveSettings({ enabled: true });
    srvRerenderNow();
  };
  var hintSeen = false;
  try {
    hintSeen = typeof store !== 'undefined' &&
      !!store.get('serverHintSeen', false);
  } catch (e) { hintSeen = false; }
  if (!hintSeen && typeof showConfirm === 'function') {
    showConfirm({
      title: 'Lokalen Server einschalten?',
      bodyHtml: '<p>' + srvEsc(SERVER_WEAK_PHONE_HINT) + '</p>' +
        '<p>Die Bibliothek ist dann im eingestellten Netz ' +
        '(WLAN' + (config.settings.allowHotspot
          ? '/Hotspot – Hotspot kann mobiles Datenvolumen ' +
            'verbrauchen' : '') +
        ') unter der Adresse des Handys erreichbar (mit PIN, ' +
        'nur private Netze).</p>',
      confirmLabel: 'Verstanden, einschalten',
      onConfirm: function () {
        try {
          if (typeof store !== 'undefined') {
            store.set('serverHintSeen', true);
          }
        } catch (e) { /* egal */ }
        doEnable();
      }
    });
    return;
  }
  doEnable();
}

function bindServerSettings(rerender) {
  srvRerender = rerender || srvRerender;
  if (typeof document === 'undefined') return;
  var on = function (id, event, fn) {
    var el = document.getElementById(id);
    if (el) el.addEventListener(event, function () { fn(el); });
  };
  on('srv-start', 'click', srvEnableServer);
  on('srv-stop', 'click', function () {
    srvNotice = '';
    srvSaveSettings({ enabled: false });
    srvRerenderNow();
  });
  on('srv-refresh', 'click', function () {
    srvNotice = '';
    srvConfig();
    srvRerenderNow();
  });
  var saveToggle = function (id, key) {
    on(id, 'change', function (el) {
      srvNotice = '';
      srvSaveSettings((function () {
        var patch = {};
        patch[key] = !!el.checked;
        return patch;
      })());
      srvRerenderNow();
    });
  };
  saveToggle('srv-allow-upload', 'allowUpload');
  on('srv-allow-hotspot', 'change', function (el) {
    srvNotice = '';
    srvSaveSettings({
      allowHotspot: !!el.checked,
      networkMode: el.checked ? 'both' : 'wifi'
    });
    srvRerenderNow();
  });
  on('srv-network-mode', 'change', function (el) {
    srvNotice = '';
    srvSaveSettings({ networkMode: el.value });
    srvRerenderNow();
  });
  saveToggle('srv-boot-start', 'bootStart');
  saveToggle('srv-wake-lock', 'wakeLock');
  saveToggle('srv-low-battery-stop', 'lowBatteryStop');
  on('srv-auto-off', 'change', function (el) {
    srvSaveSettings({ autoOffHours: parseInt(el.value, 10) || 0 });
    srvRerenderNow();
  });
  on('srv-low-battery-percent', 'change', function (el) {
    srvSaveSettings({
      lowBatteryPercent: parseInt(el.value, 10) || 20
    });
    srvRerenderNow();
  });
  on('srv-pin-protection', 'change', function (el) {
    el.checked = true;
    srvNotice = 'PIN ist Pflicht und kann nicht ausgestellt ' +
      'werden.';
    srvRerenderNow();
  });
  on('srv-pin-save', 'click', function () {
    var config = srvConfig();
    var oldEl = document.getElementById('srv-pin-old');
    var newEl = document.getElementById('srv-pin-new');
    var repeatEl = document.getElementById('srv-pin-repeat');
    var oldPin = oldEl ? oldEl.value : '';
    var newPin = newEl ? newEl.value : '';
    var repeatPin = repeatEl ? repeatEl.value : '';
    var error = validatePinChange(oldPin, newPin, repeatPin,
      config.hasPin);
    if (error) {
      srvNotice = error;
      srvRerenderNow();
      return;
    }
    var bridge = srvBridge();
    if (!bridge || !bridge.serverSetPin) {
      srvNotice = 'Android-Brücke für den Server ist noch nicht ' +
        'verbunden – PIN wurde nicht gespeichert.';
      srvRerenderNow();
      return;
    }
    srvNotice = '';
    srvApplyResult(bridge.serverSetPin(oldPin, newPin));
    if (!srvMemoryConfig.error) {
      srvNotice = 'PIN gespeichert. Sie wird nie angezeigt.';
    }
    srvRerenderNow();
  });
  on('srv-battery-exemption', 'click', function () {
    var bridge = srvBridge();
    if (bridge && bridge.serverRequestBatteryExemption) {
      bridge.serverRequestBatteryExemption();
    } else {
      srvNotice = 'Android-Brücke für den Server ist noch nicht ' +
        'verbunden.';
      srvRerenderNow();
    }
  });
}

/* ---------- Haushalt: Web-Uploads + Metadaten-Spiegel ----------
   Koordinator-Hook: beim Routenwechsel/Start einmal
   serverHousekeeping() aufrufen (siehe Bericht). */

var srvHousekeepingAt = 0;

function serverHousekeeping(force) {
  var bridge = srvBridge();
  if (!bridge) return;
  var now = Date.now();
  if (!force && now - srvHousekeepingAt < 5000) return;
  srvHousekeepingAt = now;
  try {
    if (bridge.serverPendingImports &&
        typeof myFiles === 'function' &&
        typeof saveMyFiles === 'function') {
      var pending = JSON.parse(bridge.serverPendingImports() ||
        '[]');
      if (Array.isArray(pending) && pending.length) {
        var result = drainPendingServerImports({
          pending: pending, files: myFiles()
        });
        if (result.added.length) {
          saveMyFiles(result.files);
          result.added.forEach(function (file) {
            if ((file.format === 'STL' || file.format === '3MF') &&
                typeof generateThumb === 'function') {
              generateThumb(file);
            }
          });
        }
      }
    }
    if (bridge.serverPendingSync) {
      var pendingSync = JSON.parse(
        bridge.serverPendingSync() || '[]');
      if (Array.isArray(pendingSync)) {
        pendingSync.forEach(function (entry) {
          if (entry && entry.kind) {
            srvApplySyncData(entry.kind, entry.action, entry.data,
              entry.name);
          }
        });
      }
    }
    if (bridge.serverMirrorLibraryMeta &&
        typeof myFiles === 'function') {
      var extra = {};
      try {
        if (typeof store !== 'undefined') {
          extra.favFiles = store.get('favFiles', []);
          extra.favFolders = store.get('favFolders', []);
        }
      } catch (e) { /* Favoriten sind optional */ }
      try {
        if (typeof DruckVerlauf !== 'undefined' &&
            DruckVerlauf.list) {
          extra.history = DruckVerlauf.list();
        }
      } catch (e) { /* Verlauf ist optional */ }
      try { extra.sync = srvSyncLocalData(); } catch (e) {}
      var meta = buildLibraryMeta(myFiles(),
        typeof myFolders === 'function' ? myFolders() : [],
        typeof fileMetaMap === 'function' ? fileMetaMap() : {},
        extra);
      bridge.serverMirrorLibraryMeta(JSON.stringify(meta));
    }
  } catch (e) { /* Haushalt darf die App nie stören */ }
}

/* ---------- PC-Weboberfläche: reine Logik (Node-testbar) ----------
   Läuft nur im Browser (siehe srvWebBoot unten). Deutsch ist
   Ausgangssprache; Englisch vollständig über SRV_WEB_EN, andere
   Sprachen über i18n.js (DOM-Übersetzung der deutschen Texte,
   fehlende Texte bleiben deutsch statt kaputt). */

var SRV_WEB_THEMES = ['original', 'hell', 'dunkel'];
var SRV_WEB_LANGS = ['de', 'en', 'es', 'fr', 'it', 'pl', 'nl', 'tr'];
var SRV_WEB_LANG_NAMES = {
  de: 'Deutsch', en: 'English', es: 'Español', fr: 'Français',
  it: 'Italiano', pl: 'Polski', nl: 'Nederlands', tr: 'Türkçe'
};

function srvWebNormalizeTheme(theme) {
  return SRV_WEB_THEMES.indexOf(theme) >= 0 ? theme : 'original';
}
function srvWebNormalizeLang(lang, systemLang) {
  if (SRV_WEB_LANGS.indexOf(lang) >= 0) return lang;
  var sys = String(systemLang || '').slice(0, 2).toLowerCase();
  return SRV_WEB_LANGS.indexOf(sys) >= 0 ? sys : 'de';
}

var SRV_WEB_EN = {
  'Start': 'Home',
  'Letzte G-Codes': 'Recent G-codes',
  'Bibliothek': 'Library',
  'Favoriten': 'Favorites',
  'G-Code': 'G-code',
  'Drucker': 'Printer',
  'Teile-Generator': 'Part generator',
  'Upload': 'Upload',
  'Abmelden': 'Sign out',
  'Design': 'Theme',
  'Original': 'Original',
  'Hell': 'Light',
  'Dunkel': 'Dark',
  'Sprache': 'Language',
  'Suchen (Name, Ordner, Tag, Notiz)':
    'Search (name, folder, tag, note)',
  'Alle Ordner': 'All folders',
  'Alle Formate': 'All formats',
  'Raster': 'Grid',
  'Liste': 'List',
  'Herunterladen': 'Download',
  'Details': 'Details',
  'Schließen': 'Close',
  'Keine Treffer.': 'No matches.',
  ['Noch keine G-Codes. In der App slicen, dann steht der ' +
    'neueste hier oben.']:
    'No G-codes yet. Slice in the app and the newest will ' +
    'appear here first.',
  'Ohne USB/SD am Handy': 'No USB/SD needed on the phone',
  ['G-Code herunterladen und am PC auf die SD-Karte kopieren – ' +
    'oder in der App an Drucker/Home Assistant weiterreichen. ' +
    'Druckstart über diese Seite gibt es bewusst nicht, nur in ' +
    'der App mit Bestätigung.']:
    'Download the G-code and copy it to the SD card on your PC, ' +
    'or pass it to the printer/Home Assistant in the app. ' +
    'Starting a print from this page is intentionally not ' +
    'possible; only in the app, with confirmation.',
  'Alle G-Codes': 'All G-codes',
  'Modelle': 'Models',
  'Ordner': 'Folder',
  'Größe': 'Size',
  'Datum': 'Date',
  'Format': 'Format',
  'Tags': 'Tags',
  'Notiz': 'Note',
  'Favorit': 'Favorite',
  '3D-Vorschau (ziehen zum Drehen)':
    '3D preview (drag to rotate)',
  ['3D-Vorschau geht hier für STL. 3MF bitte herunterladen und ' +
    'in der App ansehen.']:
    '3D preview here works for STL. Please download 3MF and ' +
    'view it in the app.',
  'Schichtvorschau': 'Layer preview',
  'Schicht': 'Layer',
  'Vorschau laden': 'Load preview',
  'Lädt …': 'Loading …',
  'Vorschau hat nicht geklappt. Herunterladen geht trotzdem.':
    'Preview failed. Download still works.',
  'Drucker-Status (nur ansehen)': 'Printer status (view only)',
  'Aktualisieren': 'Refresh',
  'Kamera': 'Camera',
  ['Steuern und Druckstart gehen nur in der App – über diese ' +
    'Web-Seite bewusst nicht.']:
    'Control and print start only work in the app, ' +
    'intentionally not from this web page.',
  ['Home Assistant ist in der App noch nicht verbunden. ' +
    'Einrichtung in der App unter Home Assistant.']:
    'Home Assistant is not connected in the app yet. Set it up ' +
    'in the app under Home Assistant.',
  ['Home Assistant antwortet gerade nicht. Läuft HA und ist das ' +
    'Handy im Heimnetz?']:
    'Home Assistant is not responding. Is HA running and the ' +
    'phone on the home network?',
  'Keine Drucker-Entitäten in Home Assistant gefunden.':
    'No printer entities found in Home Assistant.',
  'Status': 'Status',
  'Fortschritt': 'Progress',
  'Temperaturen': 'Temperatures',
  'ACE/AMS': 'ACE/AMS',
  'Weitere Werte': 'More values',
  'Datei hierher ziehen oder auswählen':
    'Drag a file here or choose one',
  ['STL-, 3MF- oder G-Code-Datei vom Computer aufs Handy laden ' +
    '(max. 64 MB). Sie landet im Ordner „Importiert“ der App.']:
    'Upload an STL, 3MF or G-code file from your computer to ' +
    'the phone (max. 64 MB). It lands in the app’s “Importiert” ' +
    'folder.',
  ['Upload ist im Server-Reiter ausgeschaltet (nur lesend). ' +
    'Einschalten geht in der App im Seitenmenü unter „Server“.']:
    'Upload is turned off in the server tab (read-only). Turn ' +
    'it on in the app in the side menu under “Server”.',
  'Hochladen': 'Upload',
  ['ist auf dem Handy und erscheint in „Importiert“, sobald du ' +
    'die App öffnest.']:
    'is on the phone and will appear in “Importiert” once you ' +
    'open the app.',
  'Nur STL-, 3MF- und G-Code-Dateien gehen (.stl, .3mf, .gcode).':
    'Only STL, 3MF and G-code files work (.stl, .3mf, .gcode).',
  'Die Datei ist zu groß (max. 64 MB).':
    'The file is too large (max. 64 MB).',
  ['Vorlage wählen, Maße eintragen, STL herunterladen oder – ' +
    'wenn Upload erlaubt ist – ans Handy schicken. Gleiche ' +
    'Vorlagen und Maße wie in der App.']:
    'Pick a template, enter dimensions, download the STL or, ' +
    'if upload is allowed, send it to the phone. Same ' +
    'templates and dimensions as in the app.',
  ['Generator ist hier nicht verfügbar (generator.js wurde nicht ' +
    'geladen). In der App geht er trotzdem.']:
    'The generator is not available here (generator.js did not ' +
    'load). It still works in the app.',
  'STL herunterladen': 'Download STL',
  'Ans Handy schicken': 'Send to phone',
  ['Ans Handy schicken geht nur, wenn Upload in der App erlaubt ' +
    'ist. Herunterladen geht immer.']:
    'Sending to the phone only works if upload is allowed in ' +
    'the app. Download always works.',
  'Druckbett': 'Print bed',
  'Maße': 'Dimensions',
  'Warnungen': 'Warnings',
  ['PIN-Schutz ist ausgestellt: Jeder im Heimnetz kann diese ' +
    'Bibliothek sehen.']:
    'PIN protection is off: everyone on the home network can ' +
    'see this library.',
  ['Daten konnten nicht geladen werden. Läuft der Server noch ' +
    'und bist du angemeldet?']:
    'Data could not be loaded. Is the server still running and ' +
    'are you signed in?',
  'Anmelden': 'Sign in',
  'PIN stimmt nicht. Bitte PIN aus der App prüfen und noch einmal eingeben.':
    'PIN is incorrect. Please check the PIN in the app and try again.',
  'Sitzung abgelaufen. Bitte PIN erneut eingeben.':
    'Session expired. Please enter the PIN again.',
  'Anmeldung nicht möglich': 'Sign-in not possible',
  'Seite nicht gefunden': 'Page not found',
  'Datei nicht gefunden': 'File not found',
  'Lokaler Server · nur Heimnetz/Hotspot':
    'Local server · home network/hotspot only',
  ['Bitte PIN eingeben. Die Sitzung gilt 12 Stunden auf diesem ' +
    'Gerät.']:
    'Please enter the PIN. The session lasts 12 hours on this ' +
    'device.',
  ['Nur Heimnetz/Hotspot: Diese Seite ist unverschlüsselt (HTTP), die ' +
    'PIN geht also nur im eigenen WLAN/Hotspot über die Luft. Nicht ' +
    'ins Internet freigeben (kein Port-Forwarding).']:
    'Home network/hotspot only: this page is unencrypted (HTTP), ' +
    'so the PIN only travels over your own Wi-Fi/hotspot. Do not ' +
    'expose it to the internet (no port forwarding).',
  'Lokaler Server · nur Heimnetz':
    'Local server · home network only',
  'Dateien': 'files',
  'von': 'of'
};

var srvWebLang = 'de';
function srvWebT(german) {
  if (srvWebLang === 'de') return german;
  if (srvWebLang === 'en' && SRV_WEB_EN[german]) {
    return SRV_WEB_EN[german];
  }
  if (typeof translateText === 'function') {
    var translated = translateText(german, srvWebLang);
    if (translated && translated !== german) return translated;
  }
  return SRV_WEB_EN[german] || german;
}

function srvWebFormatSize(bytes) {
  bytes = Number(bytes) || 0;
  if (bytes < 1024) return bytes + ' B';
  var kb = bytes / 1024;
  if (kb < 1024) {
    return (Math.round(kb * 10) / 10).toString()
      .replace('.', srvWebLang === 'en' ? '.' : ',') + ' KB';
  }
  return (Math.round(kb / 102.4) / 10).toString()
    .replace('.', srvWebLang === 'en' ? '.' : ',') + ' MB';
}
function srvWebFormatDate(ms) {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString(
      srvWebLang === 'en' ? 'en-GB' : 'de-DE',
      { day: '2-digit', month: '2-digit', year: 'numeric',
        hour: '2-digit', minute: '2-digit' });
  } catch (e) { return ''; }
}
function srvWebFormatDuration(sec) {
  sec = Number(sec) || 0;
  if (!sec) return '';
  var h = Math.floor(sec / 3600);
  var m = Math.round((sec % 3600) / 60);
  if (m === 60) { h++; m = 0; }
  return h ? h + ' Std. ' + m + ' Min.' : m + ' Min.';
}

/* Letzte G-Codes: neueste zuerst, bei Gleichstand Name. */
function srvWebSortRecentGcodes(files) {
  return (files || []).filter(function (f) {
    return f && f.format === 'GCODE';
  }).slice().sort(function (a, b) {
    var byDate = (b.modified || 0) - (a.modified || 0);
    return byDate !== 0 ? byDate
      : String(a.name).localeCompare(String(b.name));
  });
}
function srvWebFilterFiles(files, options) {
  options = options || {};
  var words = String(options.q || '').trim().toLowerCase()
    .split(/\s+/).filter(Boolean);
  return (files || []).filter(function (f) {
    if (options.folder && f.folder !== options.folder) return false;
    if (options.format && f.format !== options.format) return false;
    if (options.favoritesOnly && !f.favorite && !f.folderFavorite) {
      return false;
    }
    if (options.modelsOnly && f.format === 'GCODE') return false;
    var hay = (f.name + ' ' + f.folder + ' ' + f.format + ' ' +
      (f.tags || '') + ' ' + (f.note || '') + ' ' +
      (f.printer || '')).toLowerCase();
    return words.every(function (word) {
      return hay.indexOf(word) >= 0;
    });
  });
}
function srvWebFolders(files) {
  var counts = {};
  (files || []).forEach(function (f) {
    counts[f.folder] = (counts[f.folder] || 0) + 1;
  });
  return Object.keys(counts).sort(function (a, b) {
    return a.localeCompare(b);
  }).map(function (name) {
    return { name: name, count: counts[name] };
  });
}
function srvWebDownloadUrl(file) {
  return '/datei?src=' + encodeURIComponent(file.src) +
    '&path=' + encodeURIComponent(file.path);
}

/* Client-Vorprüfung beim Upload; die echte Prüfung (Endung,
   Inhalt, Größe) macht immer der Server. */
function srvWebUploadCheck(name, size) {
  if (!/\.(stl|3mf|gcode|gco)$/i.test(String(name || ''))) {
    return 'Nur STL-, 3MF- und G-Code-Dateien gehen ' +
      '(.stl, .3mf, .gcode).';
  }
  if (!size) return 'Die Datei ist leer.';
  if (size > 64 * 1024 * 1024) {
    return 'Die Datei ist zu groß (max. 64 MB).';
  }
  return null;
}

/* Drucker-Entitäten (HA, Allowlist vom Server) gruppieren:
   Status/Fortschritt/Temperaturen/ACE-AMS/Rest. */
function srvWebPrinterGroups(entities) {
  var groups = { status: [], progress: [], temps: [], ace: [],
    other: [] };
  (entities || []).forEach(function (e) {
    var hay = (e.name + ' ' + e.entity).toLowerCase();
    if (/ace|ams|slot|filament/.test(hay)) groups.ace.push(e);
    else if (/temp|temperatur|nozzle|bed|hotend|düse|bett/.test(hay)) {
      groups.temps.push(e);
    } else if (/progress|fortschritt|percent|prozent|remaining|restzeit|eta/.test(hay)) {
      groups.progress.push(e);
    } else if (/status|state|print|druck|job|file|datei|layer|schicht/.test(hay)) {
      groups.status.push(e);
    } else groups.other.push(e);
  });
  return groups;
}

/* STL lesen (binär + ASCII), für die Canvas-3D-Vorschau.
   Große Modelle werden ausgedünnt (Vorschau, keine Messung). */
function srvWebParseStl(buffer, maxTriangles) {
  maxTriangles = maxTriangles || 30000;
  var bytes = buffer instanceof Uint8Array ? buffer
    : new Uint8Array(buffer);
  var triangles = [];
  var view = new DataView(bytes.buffer, bytes.byteOffset,
    bytes.byteLength);
  var binaryCount = bytes.byteLength >= 84
    ? view.getUint32(80, true) : 0;
  if (binaryCount > 0 &&
      84 + binaryCount * 50 === bytes.byteLength) {
    var stride = Math.max(1,
      Math.ceil(binaryCount / maxTriangles));
    for (var i = 0; i < binaryCount; i += stride) {
      var base = 84 + i * 50 + 12;
      var tri = [];
      for (var v = 0; v < 3; v++) {
        tri.push([
          view.getFloat32(base + v * 12, true),
          view.getFloat32(base + v * 12 + 4, true),
          view.getFloat32(base + v * 12 + 8, true)]);
      }
      triangles.push(tri);
    }
    return srvWebStlResult(triangles, binaryCount);
  }
  var text = '';
  var chunk = 65536;
  for (var off = 0; off < bytes.byteLength; off += chunk) {
    text += String.fromCharCode.apply(null,
      bytes.subarray(off, Math.min(off + chunk, bytes.byteLength)));
  }
  var vertexRe = /vertex\s+([-\d.eE+]+)\s+([-\d.eE+]+)\s+([-\d.eE+]+)/g;
  var match;
  var pending = [];
  var total = 0;
  var all = [];
  while ((match = vertexRe.exec(text)) !== null) {
    pending.push([parseFloat(match[1]), parseFloat(match[2]),
      parseFloat(match[3])]);
    if (pending.length === 3) {
      all.push(pending);
      pending = [];
      total++;
    }
  }
  var strideA = Math.max(1, Math.ceil(all.length / maxTriangles));
  for (var ai = 0; ai < all.length; ai += strideA) {
    triangles.push(all[ai]);
  }
  return srvWebStlResult(triangles, total);
}
function srvWebStlResult(triangles, totalCount) {
  var min = [Infinity, Infinity, Infinity];
  var max = [-Infinity, -Infinity, -Infinity];
  triangles.forEach(function (tri) {
    tri.forEach(function (p) {
      for (var a = 0; a < 3; a++) {
        if (p[a] < min[a]) min[a] = p[a];
        if (p[a] > max[a]) max[a] = p[a];
      }
    });
  });
  if (!triangles.length) {
    min = [0, 0, 0]; max = [0, 0, 0];
  }
  return { triangles: triangles, totalCount: totalCount,
    min: min, max: max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
}

/* Dreiecke orthografisch projizieren (reine Logik, testbar):
   liefert Flächen mit Tiefe + Schattierung, hinten zuerst. */
function srvWebProjectTriangles(parsed, rotX, rotY, width, height) {
  var center = [(parsed.min[0] + parsed.max[0]) / 2,
    (parsed.min[1] + parsed.max[1]) / 2,
    (parsed.min[2] + parsed.max[2]) / 2];
  var cosX = Math.cos(rotX), sinX = Math.sin(rotX);
  var cosY = Math.cos(rotY), sinY = Math.sin(rotY);
  var rotated = parsed.triangles.map(function (tri) {
    return tri.map(function (p) {
      var x = p[0] - center[0];
      var y = p[1] - center[1];
      var z = p[2] - center[2];
      var x1 = x * cosY + z * sinY;
      var z1 = -x * sinY + z * cosY;
      var y2 = y * cosX - z1 * sinX;
      var z2 = y * sinX + z1 * cosX;
      return [x1, y2, z2];
    });
  });
  var minX = Infinity, maxX = -Infinity;
  var minY = Infinity, maxY = -Infinity;
  rotated.forEach(function (tri) {
    tri.forEach(function (p) {
      minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
      minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]);
    });
  });
  var scale = Math.min(width / Math.max(maxX - minX, 0.001),
    height / Math.max(maxY - minY, 0.001)) * 0.9;
  var faces = rotated.map(function (tri) {
    var pts = tri.map(function (p) {
      return [width / 2 + p[0] * scale,
        height / 2 - p[1] * scale, p[2]];
    });
    var ux = pts[1][0] - pts[0][0], uy = pts[1][1] - pts[0][1];
    var vx = pts[2][0] - pts[0][0], vy = pts[2][1] - pts[0][1];
    var nz = ux * vy - uy * vx;
    var shade = Math.min(1, Math.abs(nz) /
      (Math.hypot(ux, uy) * Math.hypot(vx, vy) || 1));
    return { points: pts,
      depth: (pts[0][2] + pts[1][2] + pts[2][2]) / 3,
      shade: 0.35 + shade * 0.65 };
  });
  faces.sort(function (a, b) { return a.depth - b.depth; });
  return faces;
}

/* G-Code lesen: Meta aus Kommentaren + Schichten mit
   Extrusions-Segmenten für die Canvas-Schichtvorschau.
   Gedeckelt, damit große Dateien den Browser nicht blockieren. */
function srvWebParseGcode(text, options) {
  options = options || {};
  var maxSegments = options.maxSegments || 400000;
  var meta = { filamentG: 0, filamentMm: 0, estTimeSec: 0,
    material: '', printerModel: '', nozzleTemp: 0, bedTemp: 0 };
  var layers = [];
  var layerByZ = {};
  var x = 0, y = 0, z = 0, e = 0;
  var absoluteE = true;
  var segmentCount = 0;
  var truncated = false;
  var lines = String(text || '').split('\n');
  for (var li = 0; li < lines.length; li++) {
    var line = lines[li];
    if (line.charAt(0) === ';') {
      var m;
      if ((m = /filament used \[g\]\s*=\s*\[?([\d.]+)/i.exec(line))) {
        meta.filamentG = parseFloat(m[1]) || 0;
      } else if ((m = /filament used \[mm\]\s*=\s*\[?([\d.]+)/i.exec(line))) {
        meta.filamentMm = parseFloat(m[1]) || 0;
      } else if ((m = /estimated printing time[^=]*=\s*(?:(\d+)d\s*)?(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?/i.exec(line))) {
        meta.estTimeSec = (parseInt(m[1], 10) || 0) * 86400 +
          (parseInt(m[2], 10) || 0) * 3600 +
          (parseInt(m[3], 10) || 0) * 60 +
          (parseInt(m[4], 10) || 0);
      } else if ((m = /printer_model\s*=\s*(.+)/i.exec(line))) {
        meta.printerModel = m[1].trim().slice(0, 60);
      } else if ((m = /filament_type\s*=\s*(.+)/i.exec(line))) {
        meta.material = m[1].trim().slice(0, 30);
      } else if ((m = /nozzle_temperature\s*=\s*([\d.]+)/i.exec(line))) {
        meta.nozzleTemp = parseFloat(m[1]) || 0;
      } else if ((m = /bed_temperature\s*=\s*([\d.]+)/i.exec(line))) {
        meta.bedTemp = parseFloat(m[1]) || 0;
      }
      continue;
    }
    var code = line.split(';')[0].trim();
    if (!code) continue;
    if (/^M82\b/.test(code)) { absoluteE = true; continue; }
    if (/^M83\b/.test(code)) { absoluteE = false; continue; }
    if (/^G92\b/.test(code)) {
      var eReset = /(?:^|\s)E([-\d.]+)/.exec(code);
      if (eReset) e = parseFloat(eReset[1]) || 0;
      continue;
    }
    if (!/^G[01]\b/.test(code)) continue;
    var nx = x, ny = y, nz = z, ne = e;
    var xm = /(?:^|\s)X([-\d.]+)/.exec(code);
    var ym = /(?:^|\s)Y([-\d.]+)/.exec(code);
    var zm = /(?:^|\s)Z([-\d.]+)/.exec(code);
    var em = /(?:^|\s)E([-\d.]+)/.exec(code);
    if (xm) nx = parseFloat(xm[1]);
    if (ym) ny = parseFloat(ym[1]);
    if (zm) nz = parseFloat(zm[1]);
    var extruding = false;
    if (em) {
      var eVal = parseFloat(em[1]);
      extruding = absoluteE ? eVal > e + 0.00001 : eVal > 0.00001;
      ne = absoluteE ? eVal : e + eVal;
    }
    if (extruding && (nx !== x || ny !== y)) {
      if (segmentCount < maxSegments) {
        var key = String(Math.round(nz * 100) / 100);
        var layer = layerByZ[key];
        if (!layer) {
          layer = { z: Math.round(nz * 100) / 100, segments: [] };
          layerByZ[key] = layer;
          layers.push(layer);
        }
        layer.segments.push([x, y, nx, ny]);
        segmentCount++;
      } else {
        truncated = true;
      }
    }
    x = nx; y = ny; z = nz; e = ne;
  }
  layers.sort(function (a, b) { return a.z - b.z; });
  meta.layers = layers.length;
  return { meta: meta, layers: layers,
    segmentCount: segmentCount, truncated: truncated };
}

/* ---------- PC-Weboberfläche: Oberfläche (nur Browser) ----------
   Startet nur mit #srv-web-app (Server-Seite) oder #srv-login
   (PIN-Seite). In der App gibt es diese Elemente nie, dort
   bleibt diese Datei reine Einstellungen-Logik. */

/* Fetch mit Zeitlimit: haengende Verbindung darf die
   Weboberflaeche nicht endlos auf „Laedt …“ lassen. */
function srvWebFetch(url, timeoutMs) {
  var ctrl = typeof AbortController === 'function'
    ? new AbortController() : null;
  var timer = ctrl ? setTimeout(function () {
    try { ctrl.abort(); } catch (e) {}
  }, timeoutMs || 20000) : 0;
  var done = function () { if (timer) clearTimeout(timer); };
  return fetch(url, ctrl ? { signal: ctrl.signal } : undefined)
    .then(function (r) { done(); return r; },
      function (e) { done(); throw e; });
}
var srvWebState = {
  data: null, view: 'start', q: '', folder: '', format: '',
  layout: 'grid', theme: 'original', detail: null,
  printerTimer: null, genTemplate: '', genParams: null,
  genResult: null, notice: ''
};

function srvWebStoreGet(key, fallback) {
  try {
    var raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (e) { return fallback; }
}
function srvWebStoreSet(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); }
  catch (e) { /* Auswahl gilt für diese Sitzung */ }
}
function srvWebInitPrefs() {
  srvWebState.theme = srvWebNormalizeTheme(
    srvWebStoreGet('druckarchiv.web.theme', 'original'));
  srvWebState.layout =
    srvWebStoreGet('druckarchiv.web.layout', 'grid') === 'list'
      ? 'list' : 'grid';
  var langChoice = srvWebStoreGet('druckarchiv.language', 'de');
  srvWebLang = srvWebNormalizeLang(langChoice,
    typeof navigator !== 'undefined' ? navigator.language : 'de');
  document.documentElement.dataset.theme = srvWebState.theme;
  document.documentElement.lang = srvWebLang;
}
/* srvWebT mit i18n.js als Übersetzung für es/fr/it/pl/nl/tr
   (deutscher Ausgangstext), Englisch aus SRV_WEB_EN. */
function srvWebTranslate(german) { return srvWebT(german); }
function srvWebEsc(s) { return srvEsc(s); }
function srvWebT2(german) { return srvWebEsc(srvWebTranslate(german)); }

function srvWebPrefsHtml() {
  var themes = [['original', 'Original'], ['hell', 'Hell'],
    ['dunkel', 'Dunkel']];
  return '<div class="web-prefs">' +
    '<label>' + srvWebT2('Design') +
    ' <select id="web-theme">' + themes.map(function (theme) {
      return '<option value="' + theme[0] + '"' +
        (srvWebState.theme === theme[0] ? ' selected' : '') + '>' +
        srvWebT2(theme[1]) + '</option>';
    }).join('') + '</select></label>' +
    '<label>' + srvWebT2('Sprache') +
    ' <select id="web-lang">' + SRV_WEB_LANGS.map(function (lang) {
      return '<option value="' + lang + '"' +
        (srvWebLang === lang ? ' selected' : '') + '>' +
        SRV_WEB_LANG_NAMES[lang] + '</option>';
    }).join('') + '</select></label></div>';
}
function srvWebBindPrefs(rerender) {
  var themeEl = document.getElementById('web-theme');
  if (themeEl) themeEl.addEventListener('change', function () {
    srvWebState.theme = srvWebNormalizeTheme(themeEl.value);
    srvWebStoreSet('druckarchiv.web.theme', srvWebState.theme);
    document.documentElement.dataset.theme = srvWebState.theme;
  });
  var langEl = document.getElementById('web-lang');
  if (langEl) langEl.addEventListener('change', function () {
    srvWebLang = srvWebNormalizeLang(langEl.value, 'de');
    srvWebStoreSet('druckarchiv.language', srvWebLang);
    document.documentElement.lang = srvWebLang;
    rerender();
  });
}

function srvWebFileMetaLine(file) {
  var parts = [];
  if (file.modified) parts.push(srvWebFormatDate(file.modified));
  parts.push(srvWebFormatSize(file.size));
  if (file.printer) parts.push(file.printer);
  if (file.material) parts.push(file.material);
  if (file.estTimeSec) {
    parts.push(srvWebFormatDuration(file.estTimeSec));
  }
  if (file.filamentG) {
    parts.push((Math.round(file.filamentG * 10) / 10).toString()
      .replace('.', srvWebLang === 'en' ? '.' : ',') + ' g');
  }
  return parts.join(' · ');
}
function srvWebFileCard(file, big) {
  var download = srvWebDownloadUrl(file);
  return '<article class="web-card' + (big ? ' web-card-big' : '') +
    '">' +
    (file.thumb
      ? '<img loading="lazy" src="' + srvWebEsc(file.thumb) +
        '" alt="">'
      : '<div class="web-no-thumb">' + srvWebEsc(file.format) +
        '</div>') +
    '<h3>' + (file.favorite || file.folderFavorite ? '★ ' : '') +
    srvWebEsc(file.name) + '</h3>' +
    '<p class="web-meta">' + srvWebEsc(file.folder) + ' · ' +
    srvWebEsc(file.format) + ' · ' +
    srvWebEsc(srvWebFileMetaLine(file)) + '</p>' +
    (file.tags
      ? '<p class="web-meta">#' + srvWebEsc(file.tags) + '</p>' : '') +
    '<div class="web-card-actions">' +
    '<a class="web-btn web-btn-primary web-btn-big" href="' +
    srvWebEsc(download) + '">⬇ ' + srvWebT2('Herunterladen') +
    '</a>' +
    '<button class="web-btn" data-web-detail="' +
    srvWebEsc(file.src + '|' + file.path) + '">' +
    srvWebT2('Details') + '</button></div></article>';
}
function srvWebFileRow(file) {
  return '<div class="web-row">' +
    (file.thumb
      ? '<img loading="lazy" src="' + srvWebEsc(file.thumb) +
        '" alt="">'
      : '<div class="web-no-thumb web-no-thumb-small">' +
        srvWebEsc(file.format) + '</div>') +
    '<div class="web-row-main"><strong>' +
    (file.favorite || file.folderFavorite ? '★ ' : '') +
    srvWebEsc(file.name) + '</strong>' +
    '<div class="web-meta">' + srvWebEsc(file.folder) + ' · ' +
    srvWebEsc(file.format) + ' · ' +
    srvWebEsc(srvWebFileMetaLine(file)) + '</div></div>' +
    '<button class="web-btn" data-web-detail="' +
    srvWebEsc(file.src + '|' + file.path) + '">' +
    srvWebT2('Details') + '</button>' +
    '<a class="web-btn web-btn-primary web-btn-big" href="' +
    srvWebEsc(srvWebDownloadUrl(file)) + '">⬇ ' +
    srvWebT2('Herunterladen') + '</a></div>';
}
function srvWebFilesHtml(files, big) {
  if (!files.length) {
    return '<p>' + srvWebT2('Keine Treffer.') + '</p>';
  }
  if (srvWebState.layout === 'list' && !big) {
    return '<div class="web-list">' +
      files.map(srvWebFileRow).join('') + '</div>';
  }
  return '<div class="web-grid">' + files.map(function (file) {
    return srvWebFileCard(file, big);
  }).join('') + '</div>';
}
function srvWebToolbarHtml(files, showFolder) {
  var folders = srvWebFolders(files);
  return '<div class="web-toolbar">' +
    '<input type="search" id="web-q" value="' +
    srvWebEsc(srvWebState.q) + '" placeholder="' +
    srvWebT2('Suchen (Name, Ordner, Tag, Notiz)') +
    '" aria-label="' + srvWebT2('Suchen (Name, Ordner, Tag, Notiz)') +
    '">' +
    (showFolder
      ? '<select id="web-folder" aria-label="' +
        srvWebT2('Ordner') + '"><option value="">' +
        srvWebT2('Alle Ordner') + '</option>' +
        folders.map(function (folder) {
          return '<option value="' + srvWebEsc(folder.name) + '"' +
            (srvWebState.folder === folder.name ? ' selected' : '') +
            '>' + srvWebEsc(folder.name) + ' (' + folder.count +
            ')</option>';
        }).join('') + '</select>'
      : '') +
    '<select id="web-format" aria-label="' + srvWebT2('Format') +
    '"><option value="">' + srvWebT2('Alle Formate') + '</option>' +
    [['STL', 'STL'], ['3MF', '3MF'], ['GCODE', 'G-Code']]
      .map(function (format) {
        return '<option value="' + format[0] + '"' +
          (srvWebState.format === format[0] ? ' selected' : '') +
          '>' + format[1] + '</option>';
      }).join('') + '</select>' +
    '<div class="web-layout-toggle" role="group">' +
    '<button class="web-btn' +
    (srvWebState.layout === 'grid' ? ' web-btn-active' : '') +
    '" data-web-layout="grid">' + srvWebT2('Raster') + '</button>' +
    '<button class="web-btn' +
    (srvWebState.layout === 'list' ? ' web-btn-active' : '') +
    '" data-web-layout="list">' + srvWebT2('Liste') +
    '</button></div></div>';
}
function srvWebBindToolbar(rerender) {
  var q = document.getElementById('web-q');
  if (q) {
    var webSearchTimer = 0;
    q.addEventListener('input', function () {
      srvWebState.q = q.value;
      if (webSearchTimer) clearTimeout(webSearchTimer);
      webSearchTimer = setTimeout(function () { rerender(true); }, 120);
    });
  }
  var folder = document.getElementById('web-folder');
  if (folder) folder.addEventListener('change', function () {
    srvWebState.folder = folder.value;
    rerender();
  });
  var format = document.getElementById('web-format');
  if (format) format.addEventListener('change', function () {
    srvWebState.format = format.value;
    rerender();
  });
  document.querySelectorAll('[data-web-layout]')
    .forEach(function (button) {
      button.addEventListener('click', function () {
        srvWebState.layout = button.getAttribute('data-web-layout');
        srvWebStoreSet('druckarchiv.web.layout',
          srvWebState.layout);
        rerender();
      });
    });
}
function srvWebBindDetailButtons() {
  document.querySelectorAll('[data-web-detail]')
    .forEach(function (button) {
      button.addEventListener('click', function () {
        var key = button.getAttribute('data-web-detail');
        var file = (srvWebState.data.files || []).filter(
          function (f) { return f.src + '|' + f.path === key; })[0];
        if (file) srvWebShowDetail(file);
      });
    });
}

function srvWebStartHtml() {
  var files = srvWebState.data.files || [];
  var recent = srvWebSortRecentGcodes(files).slice(0, 8);
  var models = srvWebFilterFiles(files, { modelsOnly: true });
  return '<section class="web-hero"><h2>' +
    srvWebT2('Ohne USB/SD am Handy') + '</h2><p>' +
    srvWebT2('G-Code herunterladen und am PC auf die SD-Karte ' +
      'kopieren – oder in der App an Drucker/Home Assistant ' +
      'weiterreichen. Druckstart über diese Seite gibt es ' +
      'bewusst nicht, nur in der App mit Bestätigung.') +
    '</p></section>' +
    '<h2>' + srvWebT2('Letzte G-Codes') + '</h2>' +
    (recent.length
      ? '<div class="web-grid">' + recent.map(function (file) {
          return srvWebFileCard(file, true);
        }).join('') + '</div>'
      : '<p>' + srvWebT2('Noch keine G-Codes. In der App ' +
          'slicen, dann steht der neueste hier oben.') + '</p>') +
    '<h2>' + srvWebT2('Modelle') + '</h2>' +
    srvWebFilesHtml(models.slice(0, 12), false);
}
function srvWebLibraryHtml(favoritesOnly) {
  var files = srvWebState.data.files || [];
  var shown = srvWebFilterFiles(files, {
    q: srvWebState.q, folder: srvWebState.folder,
    format: srvWebState.format, favoritesOnly: favoritesOnly
  });
  return '<h2>' + srvWebT2(favoritesOnly ? 'Favoriten'
      : 'Bibliothek') + '</h2>' +
    srvWebToolbarHtml(files, true) +
    '<p class="web-meta">' + shown.length + ' ' +
    srvWebT2('von') + ' ' + files.length + ' ' +
    srvWebT2('Dateien') + '</p>' +
    srvWebFilesHtml(shown, false);
}
function srvWebGcodeHtml() {
  var files = srvWebState.data.files || [];
  var recent = srvWebSortRecentGcodes(
    srvWebFilterFiles(files, { q: srvWebState.q }));
  return '<h2>' + srvWebT2('Letzte G-Codes') + '</h2>' +
    '<p class="web-meta">' + srvWebT2(
      'G-Code herunterladen und am PC auf die SD-Karte ' +
      'kopieren – oder in der App an Drucker/Home Assistant ' +
      'weiterreichen. Druckstart über diese Seite gibt es ' +
      'bewusst nicht, nur in der App mit Bestätigung.') + '</p>' +
    srvWebToolbarHtml(files, false) +
    (recent.length
      ? '<div class="web-list">' + recent.map(srvWebFileRow)
          .join('') + '</div>'
      : '<p>' + srvWebT2('Noch keine G-Codes. In der App ' +
          'slicen, dann steht der neueste hier oben.') + '</p>');
}

/* Detail-Panel: Meta, Tags/Notiz, großer Download, Vorschau. */
function srvWebShowDetail(file) {
  srvWebState.detail = file;
  var overlay = document.getElementById('web-detail');
  if (!overlay) return;
  var rows = [
    ['Ordner', file.folder], ['Format', file.format],
    ['Größe', srvWebFormatSize(file.size)],
    ['Datum', srvWebFormatDate(file.modified)],
    ['Drucker', file.printer || ''],
    ['Tags', file.tags || ''], ['Notiz', file.note || '']
  ].filter(function (row) { return row[1]; });
  overlay.innerHTML = '<div class="web-detail-card" role="dialog" ' +
    'aria-label="' + srvWebEsc(file.name) + '">' +
    '<button class="web-btn web-detail-close" id="web-detail-close">' +
    srvWebT2('Schließen') + ' ✕</button>' +
    '<h2>' + (file.favorite || file.folderFavorite ? '★ ' : '') +
    srvWebEsc(file.name) + '</h2>' +
    (file.thumb
      ? '<img class="web-detail-thumb" src="' +
        srvWebEsc(file.thumb) + '" alt="">' : '') +
    '<table class="web-table">' + rows.map(function (row) {
      return '<tr><th>' + srvWebT2(row[0]) + '</th><td>' +
        srvWebEsc(row[1]) + '</td></tr>';
    }).join('') + '</table>' +
    '<p class="web-meta">' +
    srvWebEsc(srvWebFileMetaLine(file)) + '</p>' +
    '<a class="web-btn web-btn-primary web-btn-huge" href="' +
    srvWebEsc(srvWebDownloadUrl(file)) + '">⬇ ' +
    srvWebT2('Herunterladen') + '</a>' +
    '<div id="web-preview"></div></div>';
  overlay.hidden = false;
  document.getElementById('web-detail-close')
    .addEventListener('click', srvWebCloseDetail);
  overlay.addEventListener('click', function (event) {
    if (event.target === overlay) srvWebCloseDetail();
  });
  srvWebLoadPreview(file);
}
function srvWebCloseDetail() {
  var overlay = document.getElementById('web-detail');
  if (overlay) {
    overlay.hidden = true;
    overlay.innerHTML = '';
  }
  srvWebState.detail = null;
}
function srvWebLoadPreview(file) {
  var host = document.getElementById('web-preview');
  if (!host) return;
  if (file.format === '3MF') {
    host.innerHTML = '<p class="web-meta">' + srvWebT2(
      '3D-Vorschau geht hier für STL. 3MF bitte herunterladen ' +
      'und in der App ansehen.') + '</p>';
    return;
  }
  host.innerHTML = '<button class="web-btn" id="web-preview-load">' +
    srvWebT2(file.format === 'GCODE' ? 'Schichtvorschau'
      : '3D-Vorschau (ziehen zum Drehen)') + ' · ' +
    srvWebT2('Vorschau laden') + '</button>';
  document.getElementById('web-preview-load')
    .addEventListener('click', function () {
      host.innerHTML = '<p class="web-meta">' +
        srvWebT2('Lädt …') + '</p>';
      srvWebFetch(srvWebDownloadUrl(file), 60000).then(function (response) {
        if (!response.ok) throw new Error('http');
        return file.format === 'GCODE'
          ? response.text() : response.arrayBuffer();
      }).then(function (content) {
        if (file.format === 'GCODE') {
          srvWebShowGcodePreview(host, content);
        } else {
          srvWebShowStlPreview(host, content);
        }
      }).catch(function () {
        host.innerHTML = '<p class="web-warn">' + srvWebT2(
          'Vorschau hat nicht geklappt. Herunterladen geht ' +
          'trotzdem.') + '</p>';
      });
    });
}
function srvWebShowStlPreview(host, buffer) {
  var parsed = srvWebParseStl(buffer);
  if (!parsed.triangles.length) {
    host.innerHTML = '<p class="web-warn">' + srvWebT2(
      'Vorschau hat nicht geklappt. Herunterladen geht ' +
      'trotzdem.') + '</p>';
    return;
  }
  host.innerHTML = '<h3>' +
    srvWebT2('3D-Vorschau (ziehen zum Drehen)') + '</h3>' +
    '<canvas id="web-stl-canvas" width="640" height="420"></canvas>' +
    '<p class="web-meta">' +
    parsed.size.map(function (v) {
      return (Math.round(v * 10) / 10).toString()
        .replace('.', srvWebLang === 'en' ? '.' : ',');
    }).join(' × ') + ' mm · ' + parsed.totalCount +
    ' Dreiecke</p>';
  var canvas = document.getElementById('web-stl-canvas');
  var rotX = -0.9, rotY = 0.7;
  var draw = function () {
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    srvWebProjectTriangles(parsed, rotX, rotY,
      canvas.width, canvas.height).forEach(function (face) {
      var shade = Math.round(70 + face.shade * 150);
      ctx.fillStyle = 'rgb(' + shade + ',' +
        Math.round(shade * 0.72) + ',' +
        Math.round(shade * 0.42) + ')';
      ctx.beginPath();
      face.points.forEach(function (point, index) {
        if (index === 0) ctx.moveTo(point[0], point[1]);
        else ctx.lineTo(point[0], point[1]);
      });
      ctx.closePath();
      ctx.fill();
    });
  };
  draw();
  var dragging = null;
  canvas.addEventListener('pointerdown', function (event) {
    dragging = [event.clientX, event.clientY];
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener('pointermove', function (event) {
    if (!dragging) return;
    rotY += (event.clientX - dragging[0]) * 0.01;
    rotX += (event.clientY - dragging[1]) * 0.01;
    dragging = [event.clientX, event.clientY];
    draw();
  });
  canvas.addEventListener('pointerup', function () {
    dragging = null;
  });
}
function srvWebShowGcodePreview(host, text) {
  var parsed = srvWebParseGcode(text);
  if (!parsed.layers.length) {
    host.innerHTML = '<p class="web-warn">' + srvWebT2(
      'Vorschau hat nicht geklappt. Herunterladen geht ' +
      'trotzdem.') + '</p>';
    return;
  }
  var meta = parsed.meta;
  var metaParts = [];
  if (meta.printerModel) metaParts.push(meta.printerModel);
  if (meta.material) metaParts.push(meta.material);
  if (meta.estTimeSec) {
    metaParts.push(srvWebFormatDuration(meta.estTimeSec));
  }
  if (meta.filamentG) metaParts.push(meta.filamentG + ' g');
  if (meta.nozzleTemp) metaParts.push(meta.nozzleTemp + ' °C');
  if (meta.bedTemp) metaParts.push(meta.bedTemp + ' °C Bett');
  host.innerHTML = '<h3>' + srvWebT2('Schichtvorschau') +
    '</h3><canvas id="web-gcode-canvas" width="640" ' +
    'height="480"></canvas>' +
    '<label class="web-layer-label">' + srvWebT2('Schicht') +
    ' <span id="web-layer-value"></span>' +
    '<input type="range" id="web-layer" min="0" max="' +
    (parsed.layers.length - 1) + '" value="' +
    (parsed.layers.length - 1) + '"></label>' +
    '<p class="web-meta">' + srvWebEsc(metaParts.join(' · ')) +
    (parsed.truncated
      ? ' · Vorschau gekürzt (große Datei)' : '') + '</p>';
  var canvas = document.getElementById('web-gcode-canvas');
  var slider = document.getElementById('web-layer');
  var label = document.getElementById('web-layer-value');
  var minX = Infinity, minY = Infinity;
  var maxX = -Infinity, maxY = -Infinity;
  parsed.layers.forEach(function (layer) {
    layer.segments.forEach(function (seg) {
      minX = Math.min(minX, seg[0], seg[2]);
      maxX = Math.max(maxX, seg[0], seg[2]);
      minY = Math.min(minY, seg[1], seg[3]);
      maxY = Math.max(maxY, seg[1], seg[3]);
    });
  });
  var draw = function () {
    var index = parseInt(slider.value, 10) || 0;
    var layer = parsed.layers[index];
    label.textContent = (index + 1) + ' / ' +
      parsed.layers.length + ' · Z ' + layer.z + ' mm';
    var ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    var scale = Math.min(canvas.width / Math.max(maxX - minX, 1),
      canvas.height / Math.max(maxY - minY, 1)) * 0.94;
    var ox = (canvas.width - (maxX - minX) * scale) / 2;
    var oy = (canvas.height - (maxY - minY) * scale) / 2;
    ctx.strokeStyle = '#e8710a';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    layer.segments.forEach(function (seg) {
      ctx.moveTo(ox + (seg[0] - minX) * scale,
        canvas.height - oy - (seg[1] - minY) * scale);
      ctx.lineTo(ox + (seg[2] - minX) * scale,
        canvas.height - oy - (seg[3] - minY) * scale);
    });
    ctx.stroke();
  };
  slider.addEventListener('input', draw);
  draw();
}

/* Drucker-Ansicht: nur ansehen (HA-Status/Kamera). Steuern und
   Druckstart bewusst nicht über Web – nur in der App. */
function srvWebPrinterHtml() {
  return '<h2>' + srvWebT2('Drucker-Status (nur ansehen)') +
    '</h2><div class="web-toolbar">' +
    '<button class="web-btn" id="web-printer-refresh">' +
    srvWebT2('Aktualisieren') + '</button></div>' +
    '<div id="web-printer-body"><p class="web-meta">' +
    srvWebT2('Lädt …') + '</p></div>' +
    '<p class="web-meta">' + srvWebT2(
      'Steuern und Druckstart gehen nur in der App – über diese ' +
      'Web-Seite bewusst nicht.') + '</p>';
}
var srvWebPrinterLoading = false;
function srvWebLoadPrinter() {
  var host = document.getElementById('web-printer-body');
  if (!host || srvWebPrinterLoading) return;
  srvWebPrinterLoading = true;
  srvWebFetch('/api/drucker').then(function (response) {
    if (response.status === 401) {
      window.location.href = '/login';
      throw new Error('login');
    }
    return response.json();
  }).then(function (data) {
    srvWebPrinterLoading = false;
    if (!document.getElementById('web-printer-body')) return;
    if (!data.configured) {
      host.innerHTML = '<p>' + srvWebT2(
        'Home Assistant ist in der App noch nicht verbunden. ' +
        'Einrichtung in der App unter Home Assistant.') + '</p>';
      return;
    }
    if (data.error) {
      host.innerHTML = '<p class="web-warn">' + srvWebT2(
        'Home Assistant antwortet gerade nicht. Läuft HA und ' +
        'ist das Handy im Heimnetz?') + '</p>';
      return;
    }
    var groups = srvWebPrinterGroups(data.entities || []);
    var groupHtml = function (title, entities) {
      if (!entities.length) return '';
      return '<h3>' + srvWebT2(title) +
        '</h3><table class="web-table">' +
        entities.map(function (entity) {
          return '<tr><th>' + srvWebEsc(entity.name) +
            '</th><td>' + srvWebEsc(entity.state) +
            (entity.unit ? ' ' + srvWebEsc(entity.unit) : '') +
            '</td></tr>';
        }).join('') + '</table>';
    };
    var html = groupHtml('Status', groups.status) +
      groupHtml('Fortschritt', groups.progress) +
      groupHtml('Temperaturen', groups.temps) +
      groupHtml('ACE/AMS', groups.ace) +
      groupHtml('Weitere Werte', groups.other);
    if (!html) {
      html = '<p>' + srvWebT2(
        'Keine Drucker-Entitäten in Home Assistant gefunden.') +
        '</p>';
    }
    (data.cameras || []).forEach(function (camera) {
      html += '<h3>' + srvWebT2('Kamera') + ': ' +
        srvWebEsc(camera.name) + '</h3>' +
        '<img class="web-camera" src="/drucker/kamera?entity=' +
        encodeURIComponent(camera.entity) + '&t=' + Date.now() +
        '" alt="' + srvWebT2('Kamera') + ': ' +
        srvWebEsc(camera.name) + '">';
    });
    host.innerHTML = html;
  }).catch(function () {
    srvWebPrinterLoading = false;
    if (host && document.getElementById('web-printer-body')) {
      host.innerHTML = '<p class="web-warn">' + srvWebT2(
        'Home Assistant antwortet gerade nicht. Läuft HA und ' +
        'ist das Handy im Heimnetz?') + '</p>';
    }
  });
}

/* Teile-Generator am PC: gleiche Vorlagen/Maße wie in der App
   (generator.js wird vom Server ausgeliefert). STL herunterladen
   geht immer, ans Handy schicken nur bei erlaubtem Upload. */
function srvWebGeneratorAvailable() {
  return typeof GEN_TEMPLATES !== 'undefined' &&
    typeof generatePart === 'function' &&
    typeof genStlBinary === 'function';
}
function srvWebGeneratorHtml() {
  if (!srvWebGeneratorAvailable()) {
    return '<h2>' + srvWebT2('Teile-Generator') + '</h2><p>' +
      srvWebT2('Generator ist hier nicht verfügbar ' +
        '(generator.js wurde nicht geladen). In der App geht ' +
        'er trotzdem.') + '</p>';
  }
  if (!srvWebState.genTemplate) {
    srvWebState.genTemplate = GEN_TEMPLATES[0].id;
    srvWebState.genParams = null;
  }
  var template = GEN_TEMPLATES.filter(function (tpl) {
    return tpl.id === srvWebState.genTemplate;
  })[0] || GEN_TEMPLATES[0];
  if (!srvWebState.genParams) {
    srvWebState.genParams = genDefaultParams(template);
  }
  var params = srvWebState.genParams;
  return '<h2>' + srvWebT2('Teile-Generator') + '</h2><p>' +
    srvWebT2('Vorlage wählen, Maße eintragen, STL ' +
      'herunterladen oder – wenn Upload erlaubt ist – ans ' +
      'Handy schicken. Gleiche Vorlagen und Maße wie in der ' +
      'App.') + '</p>' +
    '<div class="web-gen-layout"><div>' +
    '<label class="web-field">' + srvWebT2('Teile-Generator') +
    '<select id="web-gen-template">' +
    GEN_TEMPLATES.map(function (tpl) {
      return '<option value="' + srvWebEsc(tpl.id) + '"' +
        (tpl.id === template.id ? ' selected' : '') + '>' +
        srvWebEsc((tpl.icon ? tpl.icon + ' ' : '') + tpl.name) +
        '</option>';
    }).join('') + '</select></label>' +
    (template.benefit
      ? '<p class="web-meta">' + srvWebEsc(template.benefit) +
        '</p>' : '') +
    '<label class="web-field">' + srvWebT2('Druckbett') +
    '<select id="web-gen-bed">' +
    Object.keys(GEN_BEDS).map(function (key) {
      return '<option value="' + key + '">' +
        srvWebEsc(GEN_BEDS[key].name + ' (' + GEN_BEDS[key].w +
          ' × ' + GEN_BEDS[key].d + ' mm)') + '</option>';
    }).join('') + '</select></label>' +
    '<h3>' + srvWebT2('Maße') + '</h3>' +
    template.params.map(function (field) {
      if (field.type === 'select') {
        return '<label class="web-field">' +
          srvWebEsc(field.label) +
          '<select data-gen-param="' + srvWebEsc(field.key) +
          '">' + field.options.map(function (option) {
            return '<option value="' + srvWebEsc(option[0]) + '"' +
              (String(params[field.key]) === String(option[0])
                ? ' selected' : '') + '>' +
              srvWebEsc(option[1]) + '</option>';
          }).join('') + '</select></label>';
      }
      return '<label class="web-field">' +
        srvWebEsc(field.label) + ' (' +
        srvWebEsc(field.unit || 'mm') + ')' +
        '<input type="number" data-gen-param="' +
        srvWebEsc(field.key) + '" value="' +
        srvWebEsc(params[field.key]) + '" min="' + field.min +
        '" max="' + field.max + '" step="' + field.step + '">' +
        (field.hint
          ? '<span class="web-meta">' + srvWebEsc(field.hint) +
            '</span>' : '') + '</label>';
    }).join('') +
    '</div><div><div id="web-gen-result"></div></div></div>';
}
function srvWebGeneratorRefresh() {
  var host = document.getElementById('web-gen-result');
  if (!host || !srvWebGeneratorAvailable()) return;
  var bedEl = document.getElementById('web-gen-bed');
  var result = generatePart(srvWebState.genTemplate,
    srvWebState.genParams, bedEl ? bedEl.value : 's1');
  srvWebState.genResult = result;
  if (!result.ok) {
    host.innerHTML = '<p class="web-warn">' +
      result.errors.map(srvWebEsc).join('<br>') + '</p>';
    return;
  }
  var allowUpload = srvWebState.data &&
    srvWebState.data.allowUpload;
  host.innerHTML = '<canvas id="web-gen-canvas" width="560" ' +
    'height="380"></canvas>' +
    '<p class="web-meta"><strong>' + srvWebEsc(result.name) +
    '</strong> · ' + result.size.map(function (v) {
      return (Math.round(v * 10) / 10).toString()
        .replace('.', srvWebLang === 'en' ? '.' : ',');
    }).join(' × ') + ' mm</p>' +
    (result.warnings && result.warnings.length
      ? '<p class="web-warn">' + srvWebT2('Warnungen') + ': ' +
        result.warnings.map(function (warning) {
          return srvWebEsc(warning.message || warning);
        }).join('<br>') + '</p>' : '') +
    '<div class="web-card-actions">' +
    '<button class="web-btn web-btn-primary web-btn-big" ' +
    'id="web-gen-download">⬇ ' + srvWebT2('STL herunterladen') +
    '</button>' +
    '<button class="web-btn web-btn-big" id="web-gen-send"' +
    (allowUpload ? '' : ' disabled') + '>' +
    srvWebT2('Ans Handy schicken') + '</button></div>' +
    (allowUpload ? '' : '<p class="web-meta">' + srvWebT2(
      'Ans Handy schicken geht nur, wenn Upload in der App ' +
      'erlaubt ist. Herunterladen geht immer.') + '</p>') +
    '<p class="web-meta" id="web-gen-notice"></p>';
  var canvas = document.getElementById('web-gen-canvas');
  var parsed = srvWebStlResult(result.mesh.tris,
    result.mesh.tris.length);
  var ctx = canvas.getContext('2d');
  srvWebProjectTriangles(parsed, -0.9, 0.7,
    canvas.width, canvas.height).forEach(function (face) {
      var shade = Math.round(70 + face.shade * 150);
      ctx.fillStyle = 'rgb(' + shade + ',' +
        Math.round(shade * 0.72) + ',' +
        Math.round(shade * 0.42) + ')';
      ctx.beginPath();
      face.points.forEach(function (point, index) {
        if (index === 0) ctx.moveTo(point[0], point[1]);
        else ctx.lineTo(point[0], point[1]);
      });
      ctx.closePath();
      ctx.fill();
    });
  document.getElementById('web-gen-download')
    .addEventListener('click', function () {
      var blob = new Blob([genStlBinary(result.mesh)],
        { type: 'model/stl' });
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = typeof genSanitizeFileName === 'function'
        ? genSanitizeFileName(result.name) : result.name;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(function () {
        URL.revokeObjectURL(link.href);
      }, 4000);
    });
  var send = document.getElementById('web-gen-send');
  if (send && allowUpload) {
    send.addEventListener('click', function () {
      var notice = document.getElementById('web-gen-notice');
      notice.textContent = srvWebTranslate('Lädt …');
      var form = new FormData();
      var name = typeof genSanitizeFileName === 'function'
        ? genSanitizeFileName(result.name) : result.name;
      form.append('datei',
        new Blob([genStlBinary(result.mesh)],
          { type: 'model/stl' }), name);
      srvWebUploadForm(form).then(function (answer) {
        notice.textContent = answer.name + ' ' +
          srvWebTranslate('ist auf dem Handy und erscheint in ' +
            '„Importiert“, sobald du die App öffnest.');
      }).catch(function (error) {
        notice.textContent = error.message;
      });
    });
  }
}
function srvWebBindGenerator(rerender) {
  var templateEl = document.getElementById('web-gen-template');
  if (templateEl) {
    templateEl.addEventListener('change', function () {
      srvWebState.genTemplate = templateEl.value;
      srvWebState.genParams = null;
      rerender();
    });
  }
  var bedEl = document.getElementById('web-gen-bed');
  if (bedEl) bedEl.addEventListener('change',
    srvWebGeneratorRefresh);
  document.querySelectorAll('[data-gen-param]')
    .forEach(function (input) {
      input.addEventListener('input', function () {
        var key = input.getAttribute('data-gen-param');
        srvWebState.genParams[key] =
          input.tagName === 'SELECT' ? input.value
            : parseFloat(String(input.value).replace(',', '.'));
        srvWebGeneratorRefresh();
      });
    });
  srvWebGeneratorRefresh();
}

/* Upload: Drag-and-drop + Auswahl, nur wenn in der App erlaubt.
   Server prüft Endung/Inhalt/Größe (max. 64 MB) immer selbst. */
function srvWebUploadForm(form) {
  return fetch('/upload', {
    method: 'POST',
    headers: { 'Accept': 'application/json' },
    body: form
  }).then(function (response) {
    return response.json().catch(function () { return {}; })
      .then(function (answer) {
        if (!response.ok || answer.error) {
          throw new Error(answer.error ||
            srvWebTranslate('Upload ist im Server-Reiter ' +
              'ausgeschaltet (nur lesend). Einschalten geht in ' +
              'der App im Seitenmenü unter „Server“.'));
        }
        return answer;
      });
  });
}
function srvWebUploadHtml() {
  var allowUpload = srvWebState.data &&
    srvWebState.data.allowUpload;
  if (!allowUpload) {
    return '<h2>' + srvWebT2('Upload') + '</h2><p>' +
      srvWebT2('Upload ist im Server-Reiter ausgeschaltet ' +
        '(nur lesend). Einschalten geht in der App im ' +
        'Seitenmenü unter „Server“.') + '</p>';
  }
  return '<h2>' + srvWebT2('Upload') + '</h2><p>' +
    srvWebT2('STL-, 3MF- oder G-Code-Datei vom Computer aufs ' +
      'Handy laden (max. 64 MB). Sie landet im Ordner ' +
      '„Importiert“ der App.') + '</p>' +
    '<div class="web-drop" id="web-drop" tabindex="0">' +
    '<p><strong>' +
    srvWebT2('Datei hierher ziehen oder auswählen') +
    '</strong></p>' +
    '<input type="file" id="web-upload-file" multiple ' +
    'accept=".stl,.3mf,.gcode,.gco">' +
    '<div id="web-upload-notice"></div></div>';
}
function srvWebHandleUploadFiles(fileList) {
  var notice = document.getElementById('web-upload-notice');
  var files = Array.prototype.slice.call(fileList || []);
  var chain = Promise.resolve();
  files.forEach(function (file) {
    chain = chain.then(function () {
      var check = srvWebUploadCheck(file.name, file.size);
      if (check) throw new Error(file.name + ': ' +
        srvWebTranslate(check));
      var form = new FormData();
      form.append('datei', file, file.name);
      return srvWebUploadForm(form).then(function (answer) {
        if (notice) {
          notice.innerHTML += '<p>✓ <strong>' +
            srvWebEsc(answer.name) + '</strong> ' +
            srvWebT2('ist auf dem Handy und erscheint in ' +
              '„Importiert“, sobald du die App öffnest.') + '</p>';
        }
      });
    });
  });
  chain.catch(function (error) {
    if (notice) {
      notice.innerHTML += '<p class="web-warn">' +
        srvWebEsc(error.message) + '</p>';
    }
  });
}
function srvWebBindUpload() {
  var drop = document.getElementById('web-drop');
  var input = document.getElementById('web-upload-file');
  if (!drop || !input) return;
  input.addEventListener('change', function () {
    srvWebHandleUploadFiles(input.files);
    input.value = '';
  });
  ['dragenter', 'dragover'].forEach(function (eventName) {
    drop.addEventListener(eventName, function (event) {
      event.preventDefault();
      drop.classList.add('web-drop-active');
    });
  });
  ['dragleave', 'drop'].forEach(function (eventName) {
    drop.addEventListener(eventName, function (event) {
      event.preventDefault();
      drop.classList.remove('web-drop-active');
    });
  });
  drop.addEventListener('drop', function (event) {
    srvWebHandleUploadFiles(event.dataTransfer.files);
  });
}

var SRV_WEB_VIEWS = [
  ['start', 'Start'], ['bibliothek', 'Bibliothek'],
  ['favoriten', 'Favoriten'], ['gcode', 'G-Code'],
  ['drucker', 'Drucker'], ['generator', 'Teile-Generator'],
  ['upload', 'Upload']
];
function srvWebRender(keepSearchFocus) {
  var root = document.getElementById('srv-web-app');
  if (!root || !srvWebState.data) return;
  if (srvWebState.printerTimer) {
    clearInterval(srvWebState.printerTimer);
    srvWebState.printerTimer = null;
  }
  var data = srvWebState.data;
  var viewHtml = '';
  if (srvWebState.view === 'bibliothek') {
    viewHtml = srvWebLibraryHtml(false);
  } else if (srvWebState.view === 'favoriten') {
    viewHtml = srvWebLibraryHtml(true);
  } else if (srvWebState.view === 'gcode') {
    viewHtml = srvWebGcodeHtml();
  } else if (srvWebState.view === 'drucker') {
    viewHtml = srvWebPrinterHtml();
  } else if (srvWebState.view === 'generator') {
    viewHtml = srvWebGeneratorHtml();
  } else if (srvWebState.view === 'upload') {
    viewHtml = srvWebUploadHtml();
  } else {
    viewHtml = srvWebStartHtml();
  }
  root.innerHTML =
    '<aside class="web-sidebar">' +
    '<div class="web-brand"><h1><img src="/web/icon.png" alt="" '
    + 'style="width:44px;height:44px;border-radius:11px;'
    + 'vertical-align:middle;margin-right:10px">DruckWerk</h1>' +
    '<p class="web-meta">' +
    srvWebT2('Lokaler Server · nur Heimnetz/Hotspot') + '</p></div>' +
    '<nav class="web-nav">' + SRV_WEB_VIEWS.map(function (view) {
      return '<a href="#/' + view[0] + '"' +
        (srvWebState.view === view[0]
          ? ' class="web-nav-active"' : '') + '>' +
        srvWebT2(view[1]) + '</a>';
    }).join('') + '</nav>' + srvWebPrefsHtml() +
    (data.pinProtection
      ? '<form method="post" action="/logout">' +
        '<button class="web-btn" type="submit">' +
        srvWebT2('Abmelden') + '</button></form>' : '') +
    '</aside><main class="web-main">' +
    (data.pinProtection ? '' : '<p class="web-warn">⚠ ' +
      srvWebT2('PIN-Schutz ist ausgestellt: Jeder im ' +
        'Heimnetz kann diese Bibliothek sehen.') + '</p>') +
    (srvWebState.notice
      ? '<p class="web-warn">' + srvWebEsc(srvWebState.notice) +
        '</p>' : '') +
    viewHtml + '</main>' +
    '<div id="web-detail" class="web-detail" hidden></div>';
  srvWebBindPrefs(function () { srvWebRender(); });
  srvWebBindToolbar(function (keepFocus) {
    srvWebRender(keepFocus);
  });
  srvWebBindDetailButtons();
  if (srvWebState.view === 'drucker') {
    srvWebLoadPrinter();
    var refresh = document.getElementById('web-printer-refresh');
    if (refresh) refresh.addEventListener('click',
      srvWebLoadPrinter);
    srvWebState.printerTimer = setInterval(function () {
      if (srvWebState.view === 'drucker') srvWebLoadPrinter();
    }, 15000);
  }
  if (srvWebState.view === 'generator') {
    srvWebBindGenerator(function () { srvWebRender(); });
  }
  if (srvWebState.view === 'upload') srvWebBindUpload();
  if (keepSearchFocus) {
    var search = document.getElementById('web-q');
    if (search) {
      search.focus();
      search.setSelectionRange(search.value.length,
        search.value.length);
    }
  }
}
function srvWebViewFromHash() {
  var hash = window.location.hash.replace(/^#\//, '');
  var known = SRV_WEB_VIEWS.map(function (view) { return view[0]; });
  return known.indexOf(hash) >= 0 ? hash : 'start';
}
function srvWebBootApp(root) {
  srvWebInitPrefs();
  srvWebState.view = window.location.hash
    ? srvWebViewFromHash()
    : (root.getAttribute('data-view') || 'start');
  if (SRV_WEB_VIEWS.map(function (view) { return view[0]; })
      .indexOf(srvWebState.view) < 0) {
    srvWebState.view = 'start';
  }
  root.innerHTML = '<main class="web-main"><p class="web-meta">' +
    srvWebT2('Lädt …') + '</p></main>';
  window.addEventListener('hashchange', function () {
    srvWebState.view = srvWebViewFromHash();
    srvWebCloseDetail();
    srvWebRender();
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') srvWebCloseDetail();
    if (event.key === '/' &&
        !/INPUT|SELECT|TEXTAREA/.test(
          document.activeElement.tagName)) {
      var search = document.getElementById('web-q');
      if (search) {
        event.preventDefault();
        search.focus();
      }
    }
  });
  srvWebFetch('/api/bibliothek').then(function (response) {
    if (response.status === 401) {
      window.location.href = '/login';
      throw new Error('login');
    }
    if (!response.ok) throw new Error('http');
    return response.json();
  }).then(function (data) {
    srvWebState.data = data;
    srvWebRender();
  }).catch(function () {
    root.innerHTML = '<main class="web-main"><p class="web-warn">' +
      srvWebT2('Daten konnten nicht geladen werden. Läuft der ' +
        'Server noch und bist du angemeldet?') + '</p></main>';
  });
}
/* PIN-Seite: großes Zahlenfeld (Enter meldet an), Design/Sprache
   wie in der Weboberfläche, Texte aus data-de übersetzen. */
function srvWebBootLogin(root) {
  srvWebInitPrefs();
  var translate = function () {
    root.querySelectorAll('[data-de]').forEach(function (el) {
      el.textContent = srvWebTranslate(
        el.getAttribute('data-de'));
    });
    var prefs = document.getElementById('web-login-prefs');
    if (prefs) {
      prefs.innerHTML = srvWebPrefsHtml();
      srvWebBindPrefs(translate);
    }
  };
  translate();
  var pin = document.getElementById('web-pin');
  if (pin) pin.focus();
}
function srvWebBoot() {
  if (typeof document === 'undefined') return;
  var app = document.getElementById('srv-web-app');
  if (app) { srvWebBootApp(app); return; }
  var login = document.getElementById('srv-login');
  if (login) srvWebBootLogin(login);
}
if (typeof document !== 'undefined' &&
    typeof window !== 'undefined' && window.location &&
    /^https?:$/.test(window.location.protocol)) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', srvWebBoot);
  } else {
    srvWebBoot();
  }
}

if (typeof window !== 'undefined') {
  window.renderServerSettings = renderServerSettings;
  window.renderServerPage = renderServerPage;
  window.serverReferenceHtml = serverReferenceHtml;
  window.bindServerSettings = bindServerSettings;
  window.serverHousekeeping = serverHousekeeping;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    SERVER_PORT: SERVER_PORT,
    defaultServerSettings: defaultServerSettings,
    normalizeServerSettings: normalizeServerSettings,
    normalizeServerConfig: normalizeServerConfig,
    serverPinFormatError: serverPinFormatError,
    validatePinChange: validatePinChange,
    serverStatusText: serverStatusText,
    SERVER_WEAK_PHONE_HINT: SERVER_WEAK_PHONE_HINT,
    SERVER_LIMITS: SERVER_LIMITS,
    SERVER_NO_USB_STEPS: SERVER_NO_USB_STEPS,
    SERVER_HOTSPOT_WARNING: SERVER_LIMITS[1],
    qrEncodeMatrix: qrEncodeMatrix,
    qrSvg: qrSvg,
    serverQrUrl: serverQrUrl,
    buildLibraryMeta: buildLibraryMeta,
    drainPendingServerImports: drainPendingServerImports,
    syncSanitize: syncSanitize,
    syncValidateManifest: syncValidateManifest,
    syncNormalizeManifest: syncNormalizeManifest,
    syncNormalizeEntry: syncNormalizeEntry,
    syncDiff: syncDiff,
    syncPlan: syncPlan,
    syncIsPrivateAddress: syncIsPrivateAddress,
    syncProgressPercent: syncProgressPercent,
    syncDiffSummary: syncDiffSummary,
    syncMergeMeta: syncMergeMeta,
    renderServerSettings: renderServerSettings,
    renderServerPage: renderServerPage,
    serverReferenceHtml: serverReferenceHtml,
    srvWebNormalizeTheme: srvWebNormalizeTheme,
    srvWebNormalizeLang: srvWebNormalizeLang,
    srvWebT: srvWebT,
    srvWebFormatSize: srvWebFormatSize,
    srvWebFormatDate: srvWebFormatDate,
    srvWebFormatDuration: srvWebFormatDuration,
    srvWebSortRecentGcodes: srvWebSortRecentGcodes,
    srvWebFilterFiles: srvWebFilterFiles,
    srvWebFolders: srvWebFolders,
    srvWebDownloadUrl: srvWebDownloadUrl,
    srvWebUploadCheck: srvWebUploadCheck,
    srvWebPrinterGroups: srvWebPrinterGroups,
    srvWebParseStl: srvWebParseStl,
    srvWebProjectTriangles: srvWebProjectTriangles,
    srvWebParseGcode: srvWebParseGcode,
    SRV_WEB_EN: SRV_WEB_EN
  };
}
