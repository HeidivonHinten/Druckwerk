'use strict';
/* Test-Brücke: ersetzt window.druckwerk im UI-Test (kein echtes
   Dateisystem, keine Tokens). Store bleibt im Speicher, Slicen
   wird aufgezeichnet statt eine Engine zu starten. */
const { contextBridge } = require('electron');
let store = { settings: { onboarded: true, uiMode: 'normal',
  theme: 'original', language: 'de', printer: 's1',
  filamentId: 'gen-petg' }, favorites: [], libraryRoot: null,
  links: [], importHistory: [] };
const calls = { slice: [], originalList: 0, saveText: [] };
contextBridge.exposeInMainWorld('druckwerk', {
  readClipboard: async () => '', writeClipboard: async () => true,
  getStore: async () => JSON.parse(JSON.stringify(store)),
  setStore: async patch => { store = { ...store, ...patch };
    return JSON.parse(JSON.stringify(store)); },
  pickFolder: async () => null,
  pickFile: async () => 'C:\\3D Druck\\box.stl',
  scan: async () => null, fileMeta: async () => ({ kind: 'stl', preview: [] }),
  openExternal: async () => true, reveal: async () => true,
  saveText: async (name, text) => { calls.saveText.push({ name, text });
    return 'C:\\3D Druck\\' + name; },
  save3mf: async () => 'x', saveToLibrary: async n => 'C:\\3D Druck\\' + n,
  findEngine: async () => 'C:\\Program Files\\OrcaSlicer\\orca-slicer.exe',
  openInSlicer: async () => true,
  slice: async payload => { calls.slice.push(payload);
    return { gcode: 'C:\\3D Druck\\box.gcode' }; },
  phoneTest: async () => ({}), phoneConnect: async () => ({}),
  phoneLibrary: async () => ({}), phonePrinter: async () => ({}),
  phoneCamera: async () => ({}), phoneDownload: async () => ({}),
  phoneUpload: async () => ({}),
  serverStart: async () => ({}), serverStop: async () => ({}),
  serverInfo: async () => ({}),
  syncPreview: async () => ({}), syncApply: async () => ({}),
  syncStatus: async () => ({ running: false, done: 0, total: 0, log: [] }),
  syncCancel: async () => ({}),
  printerGetSetup: async () => ({}), printerSaveSetup: async () => ({}),
  printerTest: async () => ({}), haTest: async () => ({}),
  haPrinters: async () => ({ entities: [], suggestions: {} }),
  haCamera: async () => ({}), haSaveCreds: async () => ({ hasToken: false }),
  haAction: async () => ({}), haTestModel: async () => ({ path: 'x.stl' }),
  appInfo: async () => ({ version: '1.8.0' }),
  readText: async () => '{"values":{"wall_loops":"4"}}',
  modelSources: async () => [], modelSearch: async () => [],
  openUrl: async () => true, openPlatform: async () => true,
  clearPlatformSession: async () => true,
  importToLibrary: async () => true,
  originalList: async () => { calls.originalList++;
    return [{ id: 'anycubic-next', name: 'Anycubic Slicer Next',
      brand: 'Anycubic', installed: true, version: '1.0',
      path: 'C:\\Anycubic\\AnycubicSlicerNext.exe', note: '' },
      { id: 'orcaslicer', name: 'OrcaSlicer', brand: 'Orca',
        installed: false, version: '', path: '', note: '' }]; },
  originalPickPath: async () => null,
  originalClearPath: async () => [],
  originalOpen: async () => true,
  originalDownloadPage: async () => true,
  originalDownloadInstaller: async () => ({}),
  originalOpenInstaller: async () => true,
  originalRevealInstaller: async () => true,
  originalSetDefault: async () => ({})
});
contextBridge.exposeInMainWorld('__dwTest', {
  calls: () => JSON.parse(JSON.stringify(calls)),
  store: () => JSON.parse(JSON.stringify(store))
});
