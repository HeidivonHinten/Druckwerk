'use strict';
/* HA-Diagnose/Timeout/HTTP-Fehler: kein endloses „Lädt …“.
   Kern-Regression: Frist gilt auch für den Antwortkörper,
   nicht nur bis zu den Kopfzeilen. Kein echter Token, nur Mock. */
const assert = require('assert');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { HaClient, formatDiagnosis } = require('../src/lib/ha');

const TOKEN = 'test-token-darf-nie-auftauchen';
const STATES = [
  { entity_id: 'sensor.kobra_s1_status', state: 'idle',
    attributes: { friendly_name: 'Kobra S1 Status' } },
  { entity_id: 'camera.kobra_s1', state: 'idle', attributes: {} },
  { entity_id: 'light.wohnzimmer', state: 'on', attributes: {} }
];

function serve(handler) {
  return new Promise(resolve => {
    const srv = http.createServer(handler);
    srv.listen(0, '127.0.0.1', () =>
      resolve({ srv, base: 'http://127.0.0.1:' + srv.address().port }));
  });
}
const kurz = { timeouts: { gesamtMs: 400, kameraMs: 400, befehlMs: 400 } };

(async () => {
  /* 1) Alles gut: erreichbar, Token gültig, Zählung, Text ohne Token */
  {
    const { srv, base } = await serve((req, res) => {
      if (req.headers.authorization !== 'Bearer ' + TOKEN) {
        res.writeHead(401); return res.end('{}');
      }
      if (req.url === '/api/') return res.end('{"message":"ok"}');
      if (req.url === '/api/states')
        return res.end(JSON.stringify(STATES));
      res.writeHead(404); res.end('{}');
    });
    try {
      const d = await HaClient.diagnose(base, TOKEN, kurz);
      assert.strictEqual(d.ok, true);
      assert.strictEqual(d.erreichbar, true);
      assert.strictEqual(d.tokenGueltig, true);
      assert.strictEqual(d.entitaeten, 3);
      assert.strictEqual(d.anycubic, 2);
      assert.strictEqual(d.kameras, 1);
      const text = formatDiagnosis(d);
      assert.ok(text.includes('erreichbar: ja'));
      assert.ok(text.includes('Token gültig: ja'));
      assert.ok(text.includes(base));
      assert.ok(!text.includes(TOKEN), 'Token nie im Diagnose-Text');
      assert.ok(!JSON.stringify(d).includes(TOKEN));
      const t = await new HaClient(base, TOKEN, kurz).test();
      assert.strictEqual(t.entities, 3);
      assert.ok(t.checkedAt, 'Zeitstempel für Cache');
    } finally { srv.close(); }
  }

  /* 2) Falscher Token: erreichbar ja, Token nein (401) */
  {
    const { srv, base } = await serve((req, res) => {
      res.writeHead(401); res.end('{}');
    });
    try {
      const d = await HaClient.diagnose(base, 'falsch', kurz);
      assert.strictEqual(d.ok, false);
      assert.strictEqual(d.erreichbar, true);
      assert.strictEqual(d.tokenGueltig, false);
      assert.strictEqual(d.httpStatus, 401);
      assert.ok(/Token/.test(d.meldung));
      await assert.rejects(
        new HaClient(base, 'falsch', kurz).test(),
        e => e.code === 'auth' && /Token/.test(e.message));
    } finally { srv.close(); }
  }

  /* 3) Kein Token: HA meldet 401 -> erreichbar, Token fehlt */
  {
    const { srv, base } = await serve((req, res) => {
      assert.ok(!req.headers.authorization, 'kein Token gesendet');
      res.writeHead(401); res.end('{}');
    });
    try {
      const d = await HaClient.diagnose(base, '', kurz);
      assert.strictEqual(d.erreichbar, true);
      assert.strictEqual(d.tokenVorhanden, false);
      assert.strictEqual(d.tokenGueltig, false);
      assert.ok(/kein Token/.test(d.meldung));
    } finally { srv.close(); }
  }

  /* 4) Hänger ohne Antwort: Timeout statt endlos */
  {
    const { srv, base } = await serve(() => { /* nie antworten */ });
    try {
      const t0 = Date.now();
      const d = await HaClient.diagnose(base, TOKEN, kurz);
      assert.ok(Date.now() - t0 < 3000, 'Diagnose endet zügig');
      assert.strictEqual(d.erreichbar, false);
      assert.strictEqual(d.tokenGueltig, null);
      assert.strictEqual(d.fehlerCode, 'timeout');
      assert.ok(/Zeitüberschreitung/.test(d.meldung));
      await assert.rejects(new HaClient(base, TOKEN, kurz).test(),
        e => e.code === 'timeout');
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 5) KERN: Kopfzeilen da, Körper hängt -> trotzdem Timeout */
  {
    const { srv, base } = await serve((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('{"message":"ok"'); /* nie fertig */
    });
    try {
      const t0 = Date.now();
      await assert.rejects(new HaClient(base, TOKEN, kurz).test(),
        e => e.code === 'timeout');
      assert.ok(Date.now() - t0 < 3000, 'Body-Stall endet zügig');
      const d = await HaClient.diagnose(base, TOKEN, kurz);
      assert.strictEqual(d.fehlerCode, 'timeout');
      assert.strictEqual(d.erreichbar, false);
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 6) /api/ ok, /api/states hängt: Gesamtfrist greift,
        Diagnose sagt Token gültig, Entitäten fehlen */
  {
    const { srv, base } = await serve((req, res) => {
      if (req.url === '/api/') return res.end('{"message":"ok"}');
      /* states hängt */
    });
    try {
      const d = await HaClient.diagnose(base, TOKEN, kurz);
      assert.strictEqual(d.erreichbar, true);
      assert.strictEqual(d.tokenGueltig, true);
      assert.strictEqual(d.entitaeten, null);
      assert.ok(/Entitätenliste kam nicht/.test(d.meldung));
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 7) HTTP 404 / 503 verständlich, erreichbar ja */
  for (const [status, muster] of [[404, /404/], [503, /nicht.*bereit|503/]]) {
    const { srv, base } = await serve((req, res) => {
      res.writeHead(status); res.end('{}');
    });
    try {
      const d = await HaClient.diagnose(base, TOKEN, kurz);
      assert.strictEqual(d.erreichbar, true);
      assert.strictEqual(d.httpStatus, status);
      assert.ok(muster.test(d.meldung), d.meldung);
    } finally { srv.close(); }
  }

  /* 8) 200 aber HTML (falscher Dienst/Proxy): kein HA */
  {
    const { srv, base } = await serve((req, res) => {
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end('<html>Login</html>');
    });
    try {
      const d = await HaClient.diagnose(base, TOKEN, kurz);
      assert.strictEqual(d.erreichbar, true);
      assert.strictEqual(d.tokenGueltig, null);
      assert.ok(/kein Home Assistant/.test(d.meldung));
    } finally { srv.close(); }
  }

  /* 9) Nicht erreichbar (Port zu) */
  {
    const { srv, base } = await serve((req, res) => res.end('{}'));
    await new Promise(r => srv.close(r));
    const d = await HaClient.diagnose(base, TOKEN, kurz);
    assert.strictEqual(d.erreichbar, false);
    assert.strictEqual(d.fehlerCode, 'nicht-erreichbar');
    assert.ok(/nicht erreichbar/.test(d.meldung));
  }

  /* 10) Konfig-Fehler: Diagnose wirft nie, kein Secret im Text */
  for (const [base, token] of [
    ['', TOKEN],
    ['http://example.com:8123', TOKEN],
    ['http://nutzer:geheim123@127.0.0.1:8123', TOKEN],
    ['http://[kaputt', TOKEN]
  ]) {
    const d = await HaClient.diagnose(base, token, kurz);
    assert.strictEqual(d.ok, false);
    assert.ok(d.meldung.length > 10);
    const text = formatDiagnosis(d);
    assert.ok(!text.includes(TOKEN) && !text.includes('geheim123'),
      'keine Zugangsdaten in Diagnose: ' + base);
  }

  /* 11) Service: Kopfzeilen ok + Körper hängt = ausgeführt,
         kein Fehler (sonst Doppel-Start-Gefahr); Kamera-Body
         hängt = Timeout */
  {
    const { srv, base } = await serve((req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.write('['); /* hängt */
    });
    try {
      const ha = new HaClient(base, TOKEN, kurz);
      assert.deepStrictEqual(
        await ha.service('button', 'press', { entity_id: 'button.x' }),
        { ok: true, data: null });
      await assert.rejects(ha.camera('camera.kobra_s1'),
        e => e.code === 'timeout');
    } finally { srv.closeAllConnections(); srv.close(); }
  }

  /* 12) UI-Verdrahtung: Diagnose-Knopf, kopierbar, Fehler in
         Karte mit Erneut versuchen, Cache mit Zeitstempel,
         Watchdog; Hauptprozess-Cache + IPC; Preload-Brücke */
  const root = path.join(__dirname, '..');
  const app = fs.readFileSync(
    path.join(root, 'src/renderer/app.js'), 'utf8');
  const main = fs.readFileSync(path.join(root, 'src/main.js'), 'utf8');
  const preload = fs.readFileSync(
    path.join(root, 'src/preload.js'), 'utf8');
  for (const s of ['set-ha-diag', 'set-ha-diag-text',
    'Diagnose kopieren', 'Einstellungen → Diagnose',
    'renderSettingsHaDiagnose', 'Erneut versuchen', 'haCacheText',
    'Letzter Stand (Cache, nicht live)', 'dwWithTimeout',
    'höchstens 12 Sekunden'])
    assert.ok(app.includes(s), 'Renderer fehlt: ' + s);
  for (const s of ["H('ha:diagnose'", 'haCacheSave', 'formatDiagnosis'])
    assert.ok(main.includes(s), 'Main fehlt: ' + s);
  assert.ok(preload.includes('haDiagnose'));
  assert.ok(!app.includes(TOKEN));

  console.log('HA-Diagnose OK: erreichbar/Token/Entitäten getrennt, ' +
    'Timeout inkl. Körper, HTTP-Fehler deutsch, Text ohne Token');
})().catch(e => { console.error(e); process.exit(1); });
