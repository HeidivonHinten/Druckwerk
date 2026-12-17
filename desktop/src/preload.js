'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = name => async (...args) => {
  const r = await ipcRenderer.invoke(name, ...args);
  if (!r.ok) throw new Error(r.error);
  return r.data;
};
contextBridge.exposeInMainWorld('druckwerk', {
  readClipboard: call('clipboard:readText'), writeClipboard: call('clipboard:writeText'),
  getStore: call('store:get'), setStore: call('store:set'),
  pickFolder: call('dialog:folder'), pickFile: call('dialog:file'),
  scan: call('library:scan'), fileMeta: call('file:meta'), stlTris: call('file:stlTris'),
  openExternal: call('file:openExternal'), reveal: call('file:reveal'),
  saveText: call('file:saveText'), save3mf: call('file:save3mf'), saveToLibrary: call('file:saveToLibrary'),
  findEngine: call('slicer:findEngine'), openInSlicer: call('slicer:openIn'),
  slice: call('slicer:slice'),
  phoneTest: call('phone:test'), phoneConnect: call('phone:connect'), phoneLibrary: call('phone:library'),
  phonePrinter: call('phone:printer'), phoneCamera: call('phone:camera'),
  phoneDownload: call('phone:download'), phoneUpload: call('phone:upload'),
  serverStart: call('server:start'), serverStop: call('server:stop'),
  serverInfo: call('server:info'),
  syncPreview: call('sync:preview'), syncApply: call('sync:apply'),
  syncStatus: call('sync:status'), syncCancel: call('sync:cancel'),
  printerGetSetup: call('printer:getSetup'), printerSaveSetup: call('printer:saveSetup'),
haTest: call('ha:test'), haPrinters: call('ha:printers'),
  haDiagnose: call('ha:diagnose'),
  haCamera: call('ha:camera'), haSaveCreds: call('ha:saveCreds'),
  haAction: call('ha:action'),
  haSaveDiscoveryManual: call('ha:saveDiscoveryManual'),
  haSaveDiscoveryChoice: call('ha:saveDiscoveryChoice'),
  haSelectDiscoveryPrinter: call('ha:selectDiscoveryPrinter'),
  haSavePrinterCamera: call('ha:savePrinterCamera'),
  haHeat: call('ha:heat'), haTestModel: call('ha:testModel'),
  appInfo: call('app:info'), readText: call('file:readText'), modelSources: call('models:sources'),
  modelSearch: call('models:search'), openUrl: call('url:open'),
  openPlatform: call('platform:open'), clearPlatformSession: call('platform:clearSession'),
  platformSessionInfo: call('platform:sessionInfo'),
  platformOpenExternal: call('platform:openExternal'),
  onPlatformDownload: cb => ipcRenderer.on('platform:download',
    (_e, info) => cb(info)),
  importToLibrary: call('file:importToLibrary'),
  originalList: call('original:list'), originalPickPath: call('original:pickPath'),
  originalClearPath: call('original:clearPath'), originalOpen: call('original:open'),
  originalDownloadPage: call('original:downloadPage'),
  originalDownloadInstaller: call('original:downloadInstaller'),
  originalOpenInstaller: call('original:openInstaller'),
  originalRevealInstaller: call('original:revealInstaller'),
  originalSetDefault: call('original:setDefault')
});
