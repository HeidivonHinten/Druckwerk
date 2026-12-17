'use strict';
/* Mehrsprachigkeit (v2.4): DE/EN-Schlüssel vollständig gleich,
   Kern-Tabelle in allen 8 Sprachen, Stichproben ES/FR/IT/PL/
   NL/TR, Platzhalter {name} überall gleich, Muster-Ersetzung
   mit Zahlen/°C/mm + Dezimalzeichen, Fallback Englisch,
   Systemsprache-Erkennung, keine leeren Werte, Deutsch sauber
   (Fachbegriffe mit deutschem Namen). */
const i18n = require('../assets/www/i18n.js');

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}
const LANGS = i18n.I18N_LANGUAGES;
check('8 Sprachen de/en/es/fr/it/pl/nl/tr',
  JSON.stringify(LANGS) ===
  JSON.stringify(['de', 'en', 'es', 'fr', 'it', 'pl', 'nl', 'tr']));
check('Storage-Schlüssel druckarchiv.language',
  i18n.I18N_STORAGE_KEY === 'druckarchiv.language');
check('Standard ist Deutsch (ohne Auswahl)',
  i18n.currentLanguage() === 'de' &&
  i18n.currentLanguageChoice() === 'de');

/* Schlüssel-Texte: DE- und EN-Schlüsselmenge gleich, alle
   Sprachen vorhanden, keine leeren Werte. */
const keyRows = i18n.I18N_KEYS;
const deKeys = keyRows.filter(r => r[1]).map(r => r[0]).sort();
const enKeys = keyRows.filter(r => r[2]).map(r => r[0]).sort();
check('DE/EN-Schlüssel vollständig gleich (' + deKeys.length + ')',
  JSON.stringify(deKeys) === JSON.stringify(enKeys));
check('Schlüssel eindeutig',
  new Set(keyRows.map(r => r[0])).size === keyRows.length);
check('Alle Schlüssel-Texte in allen 8 Sprachen, nie leer',
  keyRows.every(r => r.length === 9 &&
    r.slice(1).every(v => typeof v === 'string' && v.trim())));
function placeholders(text) {
  return (text.match(/\{(\w+)\}/g) || []).sort().join(',');
}
check('Platzhalter {name} in allen Sprachen gleich',
  keyRows.every(r => r.slice(2).every(v =>
    placeholders(v) === placeholders(r[1]))));
['notify.', 'server.', 'settings.language'].forEach(prefix => {
  check('Schlüssel mit Präfix ' + prefix + ' vorhanden',
    keyRows.some(r => r[0].indexOf(prefix) === 0));
});

/* Kern-Tabelle: alle Sprachen, keine leeren Werte, DE eindeutig. */
check('Kern-Tabelle groß genug (' + i18n.I18N_CORE.length + ')',
  i18n.I18N_CORE.length >= 180);
check('Kern: alle 8 Sprachen gefüllt, nie leer',
  i18n.I18N_CORE.every(r => r.length === 8 &&
    r.every(v => typeof v === 'string' && v.trim())));
check('Kern: deutsche Ausgangstexte eindeutig',
  new Set(i18n.I18N_CORE.map(r => r[0])).size ===
  i18n.I18N_CORE.length);
check('EN-Erweiterung gefüllt, nie leer (' +
  i18n.I18N_EN.length + ')',
  i18n.I18N_EN.length >= 250 &&
  i18n.I18N_EN.every(r => r[0] && r[1] && r[1].trim()));

/* Stichproben je Sprache (Menü/Einstellungen/Dialog). */
const samples = {
  en: ['Bibliothek', 'Library'], es: ['Bibliothek', 'Biblioteca'],
  fr: ['Einstellungen', 'Réglages'], it: ['Drucker', 'Stampante'],
  pl: ['Favoriten', 'Ulubione'], nl: ['Mehr', 'Meer'],
  tr: ['Sicherung', 'Yedek']
};
Object.keys(samples).forEach(lang => {
  check('Stichprobe ' + lang + ': ' + samples[lang][0] + ' -> ' +
    samples[lang][1],
    i18n.translateText(samples[lang][0], lang) ===
    samples[lang][1]);
});
check('t() mit Platzhalter (TR Benachrichtigung)',
  i18n.t('notify.printDone.title', { printer: 'Kobra S1' }, 'tr') ===
  'Baskı bitti: Kobra S1');
check('t() unbekannter Schlüssel bleibt Schlüssel, nie leer',
  i18n.t('gibt.es.nicht', null, 'fr') === 'gibt.es.nicht');

/* Fallback: EN-Erweiterung -> Englisch in anderen Sprachen;
   unbekannt -> Deutsch statt kaputt/leer. */
check('Fallback EN für Slicer-Feld in ES',
  i18n.translateText('Nahtposition', 'es') === 'Seam position');
check('Fallback EN für Generator-Warnung in PL',
  i18n.translateText('Eckenradius ist zu groß für diese Box.',
    'pl').indexOf('Corner radius') === 0);
check('Unbekannter Text bleibt deutsch',
  i18n.translateText('Völlig unbekannter Satz', 'fr') ===
  'Völlig unbekannter Satz');
check('Eigennamen bleiben (Anycubic/Home Assistant)',
  i18n.translateText('Home Assistant', 'es') ===
  'Home Assistant');

/* Deutsch sauber: Muster mit deutschem Namen + Fachbegriff,
   andere Sprachen nur Fachbegriff. */
check('DE: Crosshatch -> Kreuzschraffur (Crosshatch)',
  i18n.translateText('Crosshatch', 'de') ===
  'Kreuzschraffur (Crosshatch)');
check('DE: Infill-Muster -> Füllmuster (Infill)',
  i18n.translateText('Infill-Muster', 'de') ===
  'Füllmuster (Infill)');
check('EN/FR: Fachbegriff bleibt',
  i18n.translateText('Crosshatch', 'en') === 'Crosshatch' &&
  i18n.translateText('Crosshatch', 'fr') === 'Crosshatch');
check('DE: normaler Text unverändert',
  i18n.translateText('Bibliothek', 'de') === 'Bibliothek');

/* Muster mit Zahlen: Dezimalzeichen je Sprache. */
check('Muster: 0,28 mm (schnell) EN mit Punkt',
  i18n.translateText('0,28 mm (schnell)', 'en') ===
  '0.28 mm (fast)');
check('Muster: 0,28 mm (schnell) FR mit Komma',
  i18n.translateText('0,28 mm (schnell)', 'fr') ===
  '0,28 mm (rapide)');
check('Muster: Zählung 12 Dateien PL',
  i18n.translateText('12 Dateien', 'pl') === '12 plików');
check('Muster: Schicht 3 von 120 EN',
  i18n.translateText('Schicht 3 von 120', 'en') ===
  'Layer 3 of 120');
check('Muster: Temperatur-Zahl EN Punkt',
  i18n.translateText('70,5 °C', 'en') === '70.5 °C');
check('Muster: Generator-Warnung mit Zahl EN',
  i18n.translateText('Wand 1,0 mm ist sehr dünn und bricht ' +
    'leicht. 1,6 mm hält besser (PETG, 3 Wände).', 'en') ===
  'Wand 1.0 mm is very thin and breaks easily. ' +
  '1.6 mm holds better (PETG, 3 walls).');
check('Muster: Fix-Knopf mit Zahl EN',
  i18n.translateText('Lippe auf 4,5 mm kürzen', 'en') ===
  'Shorten lip to 4.5 mm');
check('Leerzeichen/Symbol bleiben erhalten',
  i18n.translateText('⚙ Einstellungen', 'en') === '⚙ Settings');

/* Zahlenformat je Sprache. */
check('formatNumber DE Komma, EN Punkt',
  i18n.formatNumber(1.6, 'de') === '1,6' &&
  i18n.formatNumber(1.6, 'en') === '1.6');
['es', 'fr', 'it', 'pl', 'nl', 'tr'].forEach(lang => {
  check('formatNumber ' + lang + ' Komma',
    i18n.formatNumber(0.28, lang) === '0,28');
});
check('formatTemp/formatMm',
  i18n.formatTemp(250, 'de') === '250 °C' &&
  i18n.formatMm(0.28, 'en') === '0.28 mm');

/* Systemsprache-Erkennung + Auswahl-Normalisierung. */
check('System de-DE -> de', i18n.i18nResolveSystem('de-DE') === 'de');
check('System es-ES -> es', i18n.i18nResolveSystem('es-ES') === 'es');
check('System tr_TR -> tr', i18n.i18nResolveSystem('tr_TR') === 'tr');
check('System unbekannt (ja) -> en',
  i18n.i18nResolveSystem('ja-JP') === 'en');
check('System leer -> en', i18n.i18nResolveSystem('') === 'en');
check('resolve system nutzt Systemsprache',
  i18n.i18nResolve('system', 'fr-FR') === 'fr');
check('resolve feste Sprache gewinnt',
  i18n.i18nResolve('pl', 'fr-FR') === 'pl');
check('Ungültige Auswahl -> de (Standard)',
  i18n.i18nNormalizeChoice('xx') === 'de' &&
  i18n.i18nNormalizeChoice(null) === 'de');
check('languageOptions: System + 8 Sprachen',
  i18n.languageOptions('de').length === 9 &&
  i18n.languageOptions('de')[0][0] === 'system' &&
  i18n.languageOptions('de')[1][1] === 'Deutsch');

console.log(failures ? failures + ' FEHLER' : 'Alle i18n-Tests ok');
process.exit(failures ? 1 : 0);
