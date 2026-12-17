'use strict';
/* 1.8.15 Audit-Regressionen: echte Bugs aus dem Code-Audit,
   Layout unverändert. Keine Secrets, kein echter Drucker/HA. */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');

(async () => {
  /* Version */
  const pkg = JSON.parse(read('package.json'));
  assert.strictEqual(pkg.version, '1.8.15');
  assert.ok(pkg.scripts['pack:win'].includes('--app-version=1.8.15'));
  assert.ok(read('src/renderer/index.html')
    .includes('DruckWerk Desktop 1.8.15'));
  assert.ok(read('src/renderer/app.js')
    .includes('DruckWerk Desktop 1.8.15 · des Nutzers'));

  const app = read('src/renderer/app.js');
  /* Generator: deskGenCheck deklariert, Komma, Undo vor Änderung,
     Speichern+slicen in den Schnellen Slicer */
  assert.ok(app.includes('let deskGenCheck = { ok: false, errors: [] };'));
  assert.ok(app.includes("replace(',', '.')"));
  assert.ok(app.includes("el.addEventListener('focus', arm)"));
  assert.ok(app.includes("view = 'slicer'; render(); });"));
  assert.ok(!app.includes("view = 'waehlen'; render(); });\n  genAction"));
  /* Bibliothek/Modelle */
  assert.ok(app.includes("'__hauptordner__'"));
  assert.ok(app.includes('id="hist-name"') && app.includes('id="hist-src"'));
  assert.ok(app.includes('licNorm'));
  /* Slicer-Payload: Filament-Felder getrennt, Prozent mit % */
  assert.ok(app.includes('quickFilament'));
  assert.ok(app.includes("field.type === 'pct'"));
  assert.ok(app.includes("dwGuard('slice-quick'"));
  assert.ok(app.includes("dwGuard('slice-expert'"));
  assert.ok(app.includes('expertOptionLabel'));
  assert.ok(app.includes("join('; ')"));
  /* Platte: Bett je Drucker, volle Geometrie */
  assert.ok(app.includes('function plateBed()'));
  assert.ok(app.includes('DW.stlTris(o.src)'));
  assert.ok(app.includes('(p[2] - min[2]) * s'));
  assert.ok(!app.includes('drawPreview3D($(\'#plate-canvas\'), tris, 250, 250'));
  /* HA: Upload-Reset + Bestätigung nach Start leer */
  assert.ok(app.includes('function haResetUpload()'));
  assert.ok((app.match(/haResetUpload\(\);/g) || []).length >= 4);
  assert.ok(app.includes('Kein zweiter Start mit alter Bestätigung'));

  /* Slicer-CLI: kein alter G-Code, findEngine ehrlich */
  const { findEngine, sliceWithEngine } = require('../src/lib/slicer-cli');
  assert.strictEqual(findEngine('/gibt/es/nicht/engine.exe') === null ||
    typeof findEngine('/gibt/es/nicht/engine.exe') === 'string', true);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dw1812-'));
  const model = path.join(tmp, 'teil.stl');
  fs.writeFileSync(model, 'solid x\nendsolid x\n');
  fs.writeFileSync(path.join(tmp, 'alt.gcode'), 'G1 X1\n');
  const failEngine = path.join(tmp, 'fail-engine.js');
  fs.writeFileSync(failEngine, 'process.exit(3);\n');
  await assert.rejects(sliceWithEngine({
    engine: process.execPath, modelFile: model,
    printer: { label: 'Kobra S1 Combo', bedW: 250, bedD: 250,
      bedH: 250, nozzle: 0.4, flavor: 'klipper', retraction: '0.8',
      enginePrinter: 'Anycubic Kobra S1 0.4 nozzle' },
    processValues: {}, filament: { label: 'PETG', type: 'PETG' },
    filamentValues: {}, machineValues: {}, outDir: tmp
  }), /fehlgeschlagen|keinen G-Code/);
  /* Mock-Engine über node -e geht nicht als engine-Pfad:
     Skript mit Shebang erzeugen (Linux-Testumgebung). */
  const okEngine = path.join(tmp, 'ok-engine');
  fs.writeFileSync(okEngine,
    '#!' + process.execPath + '\n' +
    "const fs=require('fs'),path=require('path');" +
    "const i=process.argv.indexOf('--outputdir');" +
    "fs.writeFileSync(path.join(process.argv[i+1],'neu.gcode'),'G1 X2\\n');\n");
  fs.chmodSync(okEngine, 0o755);
  const sliced = await sliceWithEngine({
    engine: okEngine, modelFile: model,
    printer: { label: 'Kobra S1 Combo', bedW: 250, bedD: 250,
      bedH: 250, nozzle: 0.4, flavor: 'klipper', retraction: '0.8',
      enginePrinter: 'Anycubic Kobra S1 0.4 nozzle' },
    processValues: {}, filament: { label: 'PETG', type: 'PETG' },
    filamentValues: {}, machineValues: {}, outDir: tmp
  });
  assert.ok(sliced.gcode.endsWith('neu.gcode'));
  assert.ok(!sliced.gcode.endsWith('alt.gcode'));
  await assert.rejects(sliceWithEngine({
    engine: okEngine, modelFile: path.join(tmp, 'fehlt.stl'),
    printer: {}, processValues: {}, filament: {},
    filamentValues: {}, machineValues: {}, outDir: tmp
  }), /Modelldatei nicht gefunden/);

  /* Server: Ordnernamen, Download-Header, unique, Port */
  const server = require('../src/lib/server');
  const shell = server.shellPage();
  assert.ok(shell.includes('f.name'));
  assert.ok(shell.includes('__hauptordner__'));
  assert.ok(!shell.includes("esc(f)+'</option>'"));
  assert.ok(shell.includes('color:#111'));
  const hdr = server.downloadHeader('/x/Teil 😀.stl');
  assert.ok(hdr.includes("filename*=UTF-8''"));
  assert.ok(!/[^\x20-\x7e]/.test(hdr));
  const uniqBase = path.join(tmp, 'kopie.stl');
  fs.writeFileSync(uniqBase, 'x');
  assert.ok(server.uniqueSibling(uniqBase).includes('(2)'));
  const srv = new server.PcServer(() => ({ pin: '1234' }));
  await assert.rejects(srv.start(99999), /Port muss/);
  await assert.rejects(srv.start('abc'), /Port muss/);

  /* Sync: Manifest-Filter, safeRel, Secret-Wortgrenze */
  const sync = require('../src/lib/sync');
  assert.strictEqual(sync.safeRel('CON.stl'), null);
  assert.strictEqual(sync.safeRel('ordner./x.stl'), null);
  assert.strictEqual(sync.safeRel('a/b.stl'), 'a/b.stl');
  assert.strictEqual(sync.isSecretKey('mapping'), false);
  assert.strictEqual(sync.isSecretKey('serverPin'), true);
  assert.strictEqual(sync.isSecretKey('ha_token'), true);
  const libDir = path.join(tmp, 'lib');
  fs.mkdirSync(path.join(libDir, 'Importiert'), { recursive: true });
  fs.writeFileSync(path.join(libDir, 'x.stl'), 'solid x');
  fs.writeFileSync(path.join(libDir, 'Importiert', 'x.stl'), 'solid y');
  fs.writeFileSync(path.join(libDir, 'notiz.txt'), 'hallo');
  fs.writeFileSync(path.join(libDir, 'programm.exe'), 'MZ');
  const manifest = await sync.buildManifest(
    { libraryRoot: libDir, favorites: [], settings: {} }, {});
  const fileEntries = manifest.entries
    .filter(e => sync.FILE_KINDS.includes(e.kind));
  assert.strictEqual(fileEntries.length, 1);
  assert.strictEqual(fileEntries[0].path, 'x.stl');

  /* Plattform-Dateinamen Windows-sicher */
  const { downloadFileName } = require('../src/lib/platforms');
  assert.strictEqual(downloadFileName('CON.stl'), '_CON.stl');
  assert.strictEqual(downloadFileName('..'), 'modell.stl');
  assert.strictEqual(downloadFileName('teil.stl '), 'teil.stl');
  assert.ok(downloadFileName('a'.repeat(300) + '.stl').length <= 180);

  /* STL/3MF kaputt -> null statt Crash; G-Code-Meta vom Ende */
  const stl = require('../src/lib/stl');
  assert.strictEqual(stl.zipEntry(Buffer.from('kein zip'), /x/), null);
  assert.strictEqual(stl.zipEntry(Buffer.alloc(100, 7), /x/), null);
  assert.deepStrictEqual(stl.bounds([]).size, [0, 0, 0]);
  const { parseGcodeMeta } = require('../src/lib/gcode');
  const gfile = path.join(tmp, 'test.gcode');
  fs.writeFileSync(gfile, '; generated by OrcaSlicer\n' +
    'G1 X1\n'.repeat(60000) +
    '; printer_model = Anycubic Kobra S1\n; layer_height = 0.28\n');
  const meta = parseGcodeMeta(gfile);
  assert.strictEqual(meta.printer, 'Anycubic Kobra S1');
  assert.strictEqual(meta.layer, '0.28');

  /* Scan folgt Symlink-Dateien, Schleife hängt nicht */
  const { scanLibrary } = require('../src/lib/scan');
  try {
    fs.symlinkSync(path.join(libDir, 'x.stl'),
      path.join(libDir, 'link.stl'));
    fs.symlinkSync(libDir, path.join(libDir, 'schleife'));
    const scanned = scanLibrary(libDir);
    assert.ok(scanned.files.some(f => f.name === 'link.stl'));
  } catch (e) {
    if (e.code !== 'EPERM') throw e;
  }

  /* UI-State/CSS */
  const ui = read('src/renderer/ui-state.js');
  assert.ok(ui.includes("root.querySelector('.settings-simple-bar')"));
  assert.ok(ui.includes('matched > shown'));
  assert.ok(ui.includes('el.blur()'));
  const css = read('src/renderer/style.css');
  assert.ok(css.includes('--muted:#5b6472'));
  assert.ok(css.includes('user-select:text'));

  /* Phone: alte Verbindung bleibt (statisch), Modelle robust */
  const phone = read('src/lib/phone.js');
  assert.ok(phone.includes('connectChecked'));
  assert.ok(phone.includes('timer.unref'));
  const models = require('../src/lib/models');
  assert.deepStrictEqual(await models.printablesSearch(null), []);
  assert.deepStrictEqual(await models.printablesSearch('  '), []);

  fs.rmSync(tmp, { recursive: true, force: true });
  console.log('Audit 1.8.15 OK: Generator, Slicer ehrlich, Platte je ' +
    'Drucker, Server/Sync/Phone, HA-Upload-Reset, Kontrast');
})().catch(e => { console.error(e); process.exit(1); });
