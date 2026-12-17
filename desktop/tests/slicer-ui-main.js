'use strict';
/* Echter UI-Test im Electron-Fenster (versteckt): Reiter im
   525er-Slicer, Auswahlblatt, Werte ändern/speichern, Slicen.
   Läuft über tests/test-slicer-ui.js (Node-Wrapper). */
const { app, BrowserWindow } = require('electron');
const path = require('path');
app.disableHardwareAcceleration();
const fail = msg => { throw new Error(msg); };
setTimeout(() => { console.error('SLICER-UI FEHLER: Zeitüberschreitung (Hänger?)'); process.exit(1); }, 60000);

app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 1400,
    height: 1000, webPreferences: { nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'slicer-ui-preload.js') } });
  const errors = [];
  win.webContents.on('console-message', (e, level, message) => {
    if (level >= 3) errors.push(message);
  });
  await win.loadFile(path.join(__dirname, '..', 'src', 'renderer',
    'index.html'));
  const js = code => win.webContents.executeJavaScript(code);
  const wait = async (code, what) => {
    for (let i = 0; i < 100; i++) {
      if (await js(code)) return;
      await new Promise(r => setTimeout(r, 100));
    }
    const text = await js('document.getElementById("view")' +
      '.textContent.slice(0,400)');
    fail('Warten auf ' + what + ' – Ansicht: ' + text +
      (errors.length ? ' | Konsole: ' + errors.join(' ; ') : ''));
  };
  const check = async (code, what) => {
    if (!await js(code)) fail(what);
    else console.log('  ok: ' + what);
  };

  await wait('window.__dwBooted && document.querySelector(' +
    '"#nav button[data-view=slicer]") !== null', 'Start');
  await new Promise(r => setTimeout(r, 600));

  /* --- Schneller Slicer: groß wie früher --- */
  await js('document.querySelector(' +
    '"#nav button[data-view=slicer]").click()');
  await wait('document.getElementById("view").textContent' +
    '.includes("Schneller Slicer")', 'Schneller Slicer');
  await new Promise(r => setTimeout(r, 400));
  for (const label of ['Modelldatei', 'Drucker', 'Filament',
      'ACE-Fach', 'Prozess-Preset', 'Schnell-Felder', 'Schichthöhe',
      'Wände', 'Infill', 'Stützen', 'Brim', 'Qualität',
      'Wände & Oberflächen', 'Füllung', 'Haftung',
      'Geschwindigkeiten', 'Kühlung & Filament', 'Sonstiges',
      'Mein Profil', 'Druckplatte 3D'])
    await check('document.getElementById("view").textContent' +
      '.includes(' + JSON.stringify(label) + ')',
      'Schneller Slicer zeigt: ' + label);
  await check('!!document.querySelector("[data-field=layer_height]")' +
    ' && !!document.querySelector("[data-field=wall_loops]")' +
    ' && !!document.querySelector("[data-field=sparse_infill_density]")' +
    ' && !!document.querySelector("[data-field=sparse_infill_pattern]")' +
    ' && !!document.querySelector("[data-field=enable_support]")' +
    ' && !!document.querySelector("[data-field=brim_type]")' +
    ' && !!document.querySelector("[data-field=nozzle_temperature]")' +
    ' && !!document.querySelector("[data-field=hot_plate_temp]")' +
    ' && !!document.getElementById("ace-slot")',
    'Schnell-Felder + ACE-Fach vorhanden');
  await check('document.querySelectorAll("#view [data-field]").length' +
    ' >= 115', 'Alle 115 Grund-Einstellungen im schnellen Slicer');
  /* Trennung: im Schnellen keine 525er-Reiter/Expertenleiste */
  await check('!document.querySelector("[data-cat]") &&' +
    '!document.querySelector("[data-expert]") &&' +
    '!document.getElementById("ch-q") &&' +
    '!document.getElementById("ch-reset-all") &&' +
    '!document.getElementById("ch-export") &&' +
    '!document.getElementById("export-profile") &&' +
    '!document.getElementById("preset-reset") &&' +
    '!document.getElementById("view").textContent' +
    '.includes("Prozess (300)")',
    'Schneller Slicer ohne 525-Reiter/Reset/Export-Leiste');
  await check('[...document.querySelectorAll(' +
    '"#nav-panel-slicen button[data-view]")]' +
    '.map(b=>b.dataset.view).join(",")===' +
    '"slicer,waehlen,original,gcode,testdrucke"',
    'Menü Slicen: schnell, alle 525, auswählen, G-Code, Testdrucke unten');
  /* ACE-Auswahl über eigenes Blatt, Escape schließt */
  await js('document.getElementById("ace-slot")' +
    '.parentNode.querySelector(".dw-select-btn").click()');
  await wait('!!document.querySelector(".dw-select-overlay")',
    'Auswahlblatt ACE');
  await js('document.dispatchEvent(new KeyboardEvent("keydown",' +
    '{key:"Escape",bubbles:true}))');
  await wait('!document.querySelector(".dw-select-overlay")',
    'Escape schließt Auswahlblatt');
  console.log('  ok: Auswahlblatt + Escape');
  /* Wert ändern + Slicen (Mock-Engine) */
  await js('(() => { const el = document.querySelector(' +
    '"[data-field=wall_loops]"); el.value = "4";' +
    'el.dispatchEvent(new Event("change",{bubbles:true})); })()');
  await js('document.getElementById("pick-model").click()');
  await wait('document.getElementById("model").value.includes("box.stl")',
    'Modell gewählt');
  await new Promise(r => setTimeout(r, 400));
  await js('document.getElementById("slice").click()');
  await wait('document.getElementById("slice-result").textContent' +
    '.includes("G-Code fertig")', 'Slicen schneller Slicer');
  await check('window.__dwTest.calls().slice.length === 1 &&' +
    'window.__dwTest.calls().slice[0].processValues.wall_loops === "4"',
    'Slicen übergibt geänderte Wände=4');

  /* Mein Profil: einmalige Standard-Kombi + gespeicherte Auswahl */
  await check('document.getElementById("view").textContent' +
    '.includes("8 Drucker-, 23 Filament- und 38 Prozessprofile")' +
    ' && !!document.getElementById("my-machine")' +
    ' && !!document.getElementById("my-standard")',
    'Mein Profil: 69 Presets + Druckerprofil-Auswahl');
  await check('document.getElementById("preset").value ===' +
    ' MY_PROFILES.defaults.process' +
    ' && document.getElementById("filament").value ===' +
    ' MY_PROFILES.defaults.filament' +
    ' && document.getElementById("my-machine").value ===' +
    ' MY_PROFILES.defaults.machine',
    'Standard-Kombi Kobra S1 + PETG-Profil + 0,28-Prozess gewählt');
  await check('window.__dwTest.store().settings.myProfilesV1 === true' +
    ' && window.__dwTest.store().settings.filamentId ===' +
    ' MY_PROFILES.defaults.filament' +
    ' && window.__dwTest.store().settings.slicerPreset ===' +
    ' MY_PROFILES.defaults.process' +
    ' && window.__dwTest.store().settings.myMachineProfileId ===' +
    ' MY_PROFILES.defaults.machine',
    'Auswahl gespeichert (einmalige Übernahme)');
  await check('document.querySelector("[data-field=layer_height]")' +
    '.value === "0.28"' +
    ' && document.querySelector("[data-field=sparse_infill_density]")' +
    '.value === "10"' +
    ' && document.querySelector("[data-field=brim_type]")' +
    '.value === "outer_only"',
    'Persönliche Prozesswerte sichtbar (0,28/10 %/Brim außen)');
  await check('window.__dwTest.calls().slice[0].processName ===' +
    ' "0.28mm Standard @AC KS1 - PETG"' +
    ' && window.__dwTest.calls().slice[0].filament.label ===' +
    ' "Anycubic PETG @Anycubic Kobra S1 0.4 nozzle - Petg"' +
    ' && String(window.__dwTest.calls().slice[0]' +
    '.filamentValues.nozzle_temperature) === "250"' +
    ' && String(window.__dwTest.calls().slice[0]' +
    '.filamentValues.textured_plate_temp) === "85"' +
    ' && window.__dwTest.calls().slice[0].machineValues' +
    '.nozzle_type === "hardened_steel"' +
    ' && window.__dwTest.calls().slice[0].printer.enginePrinter ===' +
    ' "Anycubic Kobra S1 0.4 nozzle -Petg"',
    'Slicen übergibt Mein Profil (Prozess/Filament/Maschine)');
  /* Alter Standard bleibt: eingebautes Preset ohne Brim/15 % */
  await js('(() => { const el = document.getElementById("preset");' +
    'el.value = "s1-028";' +
    'el.dispatchEvent(new Event("change",{bubbles:true})); })()');
  await wait('document.querySelector("[data-field=brim_type]")' +
    ' && document.querySelector("[data-field=brim_type]")' +
    '.value === "no_brim"', 'Altes Preset ohne Brim');
  await check('document.querySelector("[data-field=sparse_infill_density]")' +
    '.value === "15"',
    'Eingebauter Standard unverändert (15 %, kein Brim)');
  await js('document.getElementById("my-standard").click()');
  await wait('document.getElementById("preset").value ===' +
    ' MY_PROFILES.defaults.process', 'Mein Standard wieder geladen');
  console.log('  ok: Mein Standard laden stellt Kombi wieder her');

  /* --- 525er-Slicer: Reiter Prozess/Filament/Drucker --- */
  await js('document.querySelector(' +
    '"#nav button[data-view=waehlen]").click()');
  await wait('!!document.querySelector("[data-cat=filament]")',
    '525er-Reiter');
  await new Promise(r => setTimeout(r, 400));
  await check('document.querySelector("[data-cat=process]")' +
    '.textContent.includes("300") &&' +
    'document.querySelector("[data-cat=filament]")' +
    '.textContent.includes("116") &&' +
    'document.querySelector("[data-cat=machine]")' +
    '.textContent.includes("109")', 'Reiter Prozess/Filament/Drucker');
  await check('document.querySelectorAll("#ch-fields [data-expert]")' +
    '.length > 10', 'Prozess-Felder sichtbar');
  /* Trennung: Großer ist reiner 525-Editor ohne Schnell-Formular */
  await check('document.querySelector("#view h1").textContent===' +
    '"Alle 525 Einstellungen" &&' +
    '!!document.getElementById("ch-context") &&' +
    '!!document.getElementById("ch-to-fast") &&' +
    '!!document.getElementById("ch-reset-cat") &&' +
    '!!document.getElementById("ch-reset-all") &&' +
    '!!document.getElementById("ch-export")',
    'Alle 525: Titel, Kontext, Reset/Export vorhanden');
  await check('!document.getElementById("ch-model") &&' +
    '!document.getElementById("ch-printer") &&' +
    '!document.getElementById("ch-filament") &&' +
    '!document.getElementById("ch-ace-slot") &&' +
    '!document.getElementById("ch-preset") &&' +
    '!document.getElementById("model") &&' +
    '!document.getElementById("printer") &&' +
    '!document.getElementById("filament") &&' +
    '!document.getElementById("ace-slot") &&' +
    '!document.getElementById("preset") &&' +
    '!document.getElementById("quick-quality") &&' +
    '!document.getElementById("quick-support") &&' +
    '!document.getElementById("quick-brim") &&' +
    '!document.querySelector("#view [data-field]") &&' +
    '!document.getElementById("view").textContent' +
    '.includes("Modelldatei")',
    'Alle 525 ohne Doppelung des Schnell-Formulars');
  /* Lazy: nur gewählte Gruppe im DOM, nicht alle 525 */
  await check('document.querySelectorAll("#ch-fields [data-expert]")' +
    '.length < 150 && document.getElementById("ch-count")' +
    '.textContent.includes("nur diese Gruppe geladen")',
    'Gruppen lazy (nur eine Gruppe geladen)');
  const t0 = Date.now();
  await js('document.querySelector("[data-cat=filament]").click()');
  await wait('document.getElementById("ch-count").textContent' +
    '.includes("Filament") && !!document.querySelector(' +
    '"#ch-fields [data-expert]")', 'Reiter Filament');
  console.log('  ok: Reiter Filament (' + (Date.now() - t0) + ' ms)');
  await js('document.querySelector("[data-cat=machine]").click()');
  await wait('document.getElementById("ch-count").textContent' +
    '.includes("Drucker")', 'Reiter Drucker');
  console.log('  ok: Reiter Drucker');
  /* Gruppen-Reiter */
  await js('document.querySelector("[data-cat=process]").click()');
  await wait('document.querySelectorAll("[data-group]").length >= 6',
    'Prozess-Gruppen');
  await js('[...document.querySelectorAll("[data-group]")]' +
    '.find(b => b.dataset.group === "Stützen").click()');
  await wait('document.getElementById("ch-count").textContent' +
    '.includes("Stützen")', 'Gruppe Stützen');
  console.log('  ok: Gruppen-Reiter Stützen');
  /* Suche über alle 525: Filament-Treffer aus dem Prozess-Reiter */
  await js('(() => { const el = document.getElementById("ch-q");' +
    'el.value = "pressure_advance";' +
    'el.dispatchEvent(new Event("input",{bubbles:true})); })()');
  await wait('!!document.querySelector(' +
    '"[data-expert=pressure_advance][data-expert-cat=filament]")' +
    ' && document.getElementById("ch-count").textContent' +
    '.includes("in allen 525")', 'Suche über alle 525');
  console.log('  ok: Suche über alle 525 findet Filament-Wert');
  /* Suche seam_position (Prozess) */
  await js('(() => { const el = document.getElementById("ch-q");' +
    'el.value = "seam_position";' +
    'el.dispatchEvent(new Event("input",{bubbles:true})); })()');
  await wait('!!document.querySelector(' +
    '"[data-expert=seam_position]")', 'Suche seam_position');
  console.log('  ok: Suche findet seam_position');
  /* Wert ändern -> gespeichert, kein Neuaufbau/Hänger */
  await js('(() => { const el = document.querySelector(' +
    '"[data-expert=seam_position]"); el.value = "back";' +
    'el.dispatchEvent(new Event("change",{bubbles:true})); })()');
  await new Promise(r => setTimeout(r, 300));
  await check('window.__dwTest.store().settings.expertValues' +
    '.process.seam_position === "back"',
    'Expertenwert gespeichert (seam_position=back)');
  await check('document.activeElement !== null &&' +
    '!!document.querySelector("[data-expert=seam_position]")',
    'Feld bleibt nach Änderung stehen (kein Hänger)');
  /* Reiterwechsel behält Wert */
  await js('document.querySelector("[data-cat=filament]").click()');
  await wait('document.getElementById("ch-count").textContent' +
    '.includes("Filament")', 'Filament erneut');
  await js('document.querySelector("[data-cat=process]").click()');
  await wait('!!document.querySelector("[data-expert=seam_position]")' +
    ' && document.querySelector("[data-expert=seam_position]")' +
    '.value === "back"', 'Wert nach Reiterwechsel');
  console.log('  ok: Wert bleibt nach Reiterwechsel');
  /* Slicen aus 525er-Ansicht */
  await js('document.getElementById("ch-slice").click()');
  await wait('document.getElementById("ch-result").textContent' +
    '.includes("G-Code fertig")', 'Slicen 525er');
  await check('window.__dwTest.calls().slice.length === 2 &&' +
    'window.__dwTest.calls().slice[1].processValues' +
    '.seam_position === "back"',
    '525er-Slicen übergibt Expertenwert');
  /* Auswahl ändern führt in den Schnellen Slicer, Zurück wieder her */
  await js('document.getElementById("ch-to-fast").click()');
  await wait('document.getElementById("view").textContent' +
    '.includes("Schneller Slicer") &&' +
    '!!document.getElementById("model")', 'Zum Schnellen Slicer');
  console.log('  ok: Auswahl im Schnellen Slicer ändern');
  await js('window.__dwHandleBack()');
  await wait('!!document.querySelector("[data-cat=filament]")',
    'Zurück zu Alle 525');
  console.log('  ok: Zurück zu Alle 525 Einstellungen');
  /* Zurück/Escape: Ansicht-Verlauf statt Schließen */
  await js('window.__dwHandleBack()');
  await wait('document.getElementById("view").textContent' +
    '.includes("Schneller Slicer")', 'Zurück zum schnellen Slicer');
  console.log('  ok: Zurück geht zur vorigen Ansicht');
  /* Original-Slicer-Ansicht (loadOriginalList) + 3D-Platte */
  await js('document.querySelector(' +
    '"#nav button[data-view=original]").click()');
  await wait('document.getElementById("view").textContent' +
    '.includes("Anycubic Slicer Next") &&' +
    'document.getElementById("view").textContent' +
    '.includes("Installiert")', 'Original-Slicer');
  console.log('  ok: Original-Slicer-Ansicht lädt');
  await check('!!document.querySelector(' +
    '"#nav button[data-view=gcode]")', 'Menüpunkt G-Code/Platte');
  await js('document.querySelector(' +
    '"#nav button[data-view=gcode]").click()');
  await wait('document.querySelectorAll("[data-plate-view]")' +
    '.length >= 4' +
    ' && document.getElementById("view").textContent' +
    '.includes("Ausführliche 3D-Druckplatte")', '3D-Platte');
  console.log('  ok: Ausführliche 3D-Platte Desktop');
  /* 1.8.0: Sync-Ansicht + HA-Testdruck-Assistent */
  await js('document.querySelector(' +
    '"#nav button[data-view=sync]").click()');
  await wait('document.getElementById("view").textContent' +
    '.includes("Sync PC") && document.getElementById("view")' +
    '.textContent.includes("Kein stilles Löschen")' +
    ' && !!document.getElementById("sync-preview")', 'Sync-Ansicht');
  console.log('  ok: Sync-Ansicht mit Vorschau/Konfliktwahl');
  await js('document.querySelector(' +
    '"#nav button[data-view=drucker-test]").click()');
  await wait('!!document.getElementById("ha-testdruck")' +
    ' && document.getElementById("view").textContent' +
    '.includes("Bett frei, richtiger Drucker, Filament passt")',
    'HA-Testdruck');
  await check('document.getElementById("ha-start").disabled === true',
    'HA-Start ohne Bestätigung gesperrt');
  await check('document.querySelectorAll("[data-ha-check]").length === 0' +
    ' && !!document.getElementById("ha-confirm")' +
    ' && document.getElementById("ha-start").textContent.trim()' +
    ' === "Druck starten"',
    'eine Bestätigung statt Checkliste, Knopf Druck starten');
  console.log('  ok: HA-Testdruck geführt, eine Bestätigung');
  if (errors.length) fail('Konsolenfehler: ' + errors.join(' ; '));
  console.log('Slicer-UI OK: groß, Reiter, Gruppen, Suche, ' +
    'Auswahl, Escape/Zurück, Slicen');
  app.exit(0);
}).catch(e => { console.error('SLICER-UI FEHLER: ' +
  (e && e.message || e)); process.exit(1); });
