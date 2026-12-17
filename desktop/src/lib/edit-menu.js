'use strict';
/* Bearbeiten-Menü + Kontextmenü (Rechtsklick) für alle Textfelder.
   Reine Logik ohne Electron, damit sie testbar ist; main.js baut daraus
   die nativen Menüs. Geheimnisse (Token/PIN) werden hier nie gelesen
   oder protokolliert – nur editFlags/selectionText-Länge zählen. */

const EDIT_LABELS = {
  de: { edit: 'Bearbeiten', undo: 'Rückgängig', redo: 'Wiederholen',
    cut: 'Ausschneiden', copy: 'Kopieren', paste: 'Einfügen',
    selectAll: 'Alles auswählen' },
  en: { edit: 'Edit', undo: 'Undo', redo: 'Redo', cut: 'Cut',
    copy: 'Copy', paste: 'Paste', selectAll: 'Select All' },
  es: { edit: 'Editar', undo: 'Deshacer', redo: 'Rehacer', cut: 'Cortar',
    copy: 'Copiar', paste: 'Pegar', selectAll: 'Seleccionar todo' },
  fr: { edit: 'Modifier', undo: 'Annuler', redo: 'Rétablir', cut: 'Couper',
    copy: 'Copier', paste: 'Coller', selectAll: 'Tout sélectionner' },
  it: { edit: 'Modifica', undo: 'Annulla', redo: 'Ripeti', cut: 'Taglia',
    copy: 'Copia', paste: 'Incolla', selectAll: 'Seleziona tutto' },
  pl: { edit: 'Edycja', undo: 'Cofnij', redo: 'Ponów', cut: 'Wytnij',
    copy: 'Kopiuj', paste: 'Wklej', selectAll: 'Zaznacz wszystko' },
  nl: { edit: 'Bewerken', undo: 'Ongedaan maken', redo: 'Opnieuw',
    cut: 'Knippen', copy: 'Kopiëren', paste: 'Plakken',
    selectAll: 'Alles selecteren' },
  tr: { edit: 'Düzenle', undo: 'Geri al', redo: 'Yinele', cut: 'Kes',
    copy: 'Kopyala', paste: 'Yapıştır', selectAll: 'Tümünü seç' }
};

const EDIT_ACCELERATORS = {
  undo: 'CommandOrControl+Z',
  redo: process.platform === 'darwin' ? 'Shift+CommandOrControl+Z'
    : 'CommandOrControl+Y',
  cut: 'CommandOrControl+X',
  copy: 'CommandOrControl+C',
  paste: 'CommandOrControl+V',
  selectAll: 'CommandOrControl+A'
};

/* Sprache aus App-Einstellung (system|de|en|…) oder System-Locale. */
function resolveEditLang(setting, locale) {
  const pick = v => {
    const code = String(v || '').toLowerCase().split(/[-_]/)[0];
    return EDIT_LABELS[code] ? code : null;
  };
  if (setting && setting !== 'system') return pick(setting) || 'de';
  return pick(locale) || 'de';
}

function editItem(role, labels, enabled) {
  return { label: labels[role], role, enabled: !!enabled,
    accelerator: EDIT_ACCELERATORS[role],
    /* Tastatur macht der Renderer-Handler (Strg+V, Umschalt+Einfg) über
       die IPC-Zwischenablage – so feuert Einfügen nie doppelt. Das Menü
       zeigt die Kürzel nur an und wirkt per Klick/Rechtsklick. */
    registerAccelerator: false };
}

/* Kontextmenü-Vorlage aus den Electron-context-menu-Parametern.
   params: { isEditable, selectionText, editFlags:{canUndo,canRedo,
   canCut,canCopy,canPaste,canSelectAll} } */
function buildContextMenuTemplate(params = {}, lang = 'de') {
  const labels = EDIT_LABELS[lang] || EDIT_LABELS.de;
  const flags = params.editFlags || {};
  const hasSelection = !!(params.selectionText && params.selectionText.length);
  if (!params.isEditable) {
    if (!hasSelection) return [];
    return [editItem('copy', labels, flags.canCopy !== false),
      { type: 'separator' },
      editItem('selectAll', labels, flags.canSelectAll !== false)];
  }
  return [
    editItem('undo', labels, flags.canUndo),
    editItem('redo', labels, flags.canRedo),
    { type: 'separator' },
    editItem('cut', labels, flags.canCut),
    editItem('copy', labels, flags.canCopy),
    /* Einfügen immer anbieten, wenn die Zwischenablage Text hat oder
       Chromium keine Flags liefert – nie grundlos ausgegraut. */
    editItem('paste', labels, flags.canPaste !== false),
    { type: 'separator' },
    editItem('selectAll', labels, flags.canSelectAll !== false)
  ];
}

/* Bearbeiten-Untermenü für die (versteckte) Menüleiste. */
function buildEditSubmenu(lang = 'de') {
  const labels = EDIT_LABELS[lang] || EDIT_LABELS.de;
  return ['undo', 'redo', null, 'cut', 'copy', 'paste', null, 'selectAll']
    .map(role => role ? editItem(role, labels, true) : { type: 'separator' });
}

module.exports = { EDIT_LABELS, EDIT_ACCELERATORS, resolveEditLang,
  buildContextMenuTemplate, buildEditSubmenu };
