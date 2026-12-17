'use strict';
/* Handbuch (v2.4): 13 Kapitel mit Inhalt, Suche findet
   Stichworte, keine Secret-Muster/Tokens in den Texten,
   Kapitel-IDs eindeutig. Reine Logik aus manual.js. */
const manual = require('../assets/www/manual.js');

let failures = 0;
function check(name, cond) {
  console.log((cond ? 'OK  ' : 'FEHLER ') + name);
  if (!cond) failures++;
}

const chapters = manual.MANUAL_CHAPTERS;
const expectedIds = [
  'modi', 'erste-schritte', 'slicer', 'generator', 'teile-bibliothek',
  'druckplatte-ace',
  'home-assistant', 'cloud-lan', 'lokaler-server',
  'filament-verlauf-meldungen', 'sicherung', 'einstellungen',
  'fehlerbehebung', 'ohne-home-assistant', 'ueber-die-app'
];

check('Version 2.10.16', manual.MANUAL_VERSION === '2.10.16');
check('15 Kapitel vorhanden', chapters.length === 15);
check('Kapitel-IDs wie erwartet und in Reihenfolge',
  JSON.stringify(chapters.map(c => c.id)) ===
    JSON.stringify(expectedIds));
check('Kapitel-IDs eindeutig',
  new Set(chapters.map(c => c.id)).size === chapters.length);

chapters.forEach(c => {
  const text = manual.manualChapterText(c);
  check('Kapitel ' + c.id + ': Titel/Symbol/Kurztext',
    !!c.title && !!c.icon && !!c.kurz);
  check('Kapitel ' + c.id + ': mindestens 2 Abschnitte',
    Array.isArray(c.sections) && c.sections.length >= 2);
  check('Kapitel ' + c.id + ': jeder Abschnitt mit Titel ' +
    'und Inhalt',
    c.sections.every(s => !!s.t &&
      ((s.p || []).length + (s.steps || []).length +
       (s.list || []).length > 0 || !!s.warn || !!s.note)));
  check('Kapitel ' + c.id + ': genug Inhalt (' +
    text.length + ' Zeichen)', text.length > 500);
});

/* Suche: Stichworte finden das richtige Kapitel */
function finds(query, id) {
  return manual.manualSearch(query).some(h => h.id === id);
}
check('Suche „Token“ findet Home Assistant',
  finds('Token', 'home-assistant'));
check('Suche „PIN“ findet Lokaler Server',
  finds('PIN', 'lokaler-server'));
check('Suche „Brim“ findet Slicer', finds('Brim', 'slicer'));
check('Suche „ACE“ findet Druckplatte/ACE',
  finds('ACE', 'druckplatte-ace'));
check('Suche „Sicherung“ findet Sicherung',
  finds('Sicherung', 'sicherung'));
check('Kein Fremdmarken-Kapitel mehr',
  !manual.manualChapterById('bambu') &&
  chapters.every(c => !manual.manualChapterText(c).includes('Bambu')));
check('Suche „Generator“ findet Teile-Generator',
  finds('Generator', 'generator'));
check('Suche „Baukasten“ findet Teile-Generator',
  finds('Baukasten', 'generator'));
check('Suche „Garage“ findet Teile-Bibliothek',
  finds('Garage', 'teile-bibliothek') && finds('1060 Varianten', 'teile-bibliothek'));
const generatorText = manual.manualChapterText(
  manual.manualChapterById('generator'));
check('Generator-Kapitel: 70 Vorlagen + 1060 Varianten + Baukasten',
  generatorText.includes('70 Vorlagen') &&
  generatorText.includes('1060 Varianten') &&
  generatorText.includes('Baukasten') &&
  generatorText.includes('Druckbarkeit') &&
  generatorText.includes('Manifold'));
check('Suche ist Groß-/Kleinschreibung egal',
  finds('sicherung', 'sicherung') &&
  finds('TOKEN', 'home-assistant'));
check('Suche mit Umlaut-Ersatz (fuer -> für)',
  manual.manualSearch('fuer').length > 0);
check('Suche mit zwei Worten (alle müssen passen)',
  finds('LAN Neu-Kopplung', 'cloud-lan'));
check('Leere Suche -> keine Treffer',
  manual.manualSearch('').length === 0 &&
  manual.manualSearch('   ').length === 0);
check('Unsinn-Suche -> keine Treffer',
  manual.manualSearch('xyzzyplugh').length === 0);
const hits = manual.manualSearch('Token');
check('Treffer haben Kapitel, Abschnitt und Ausschnitt',
  hits.length > 0 && hits.every(h =>
    h.id && h.title && h.section && h.snippet.length > 10));

/* Server-Kapitel: standardmäßig aus, kein Autostart */
const serverText = manual.manualChapterText(
  manual.manualChapterById('lokaler-server'));
check('Server: standardmäßig AUS',
  /standardmäßig AUS/.test(serverText));
check('Server: kein Autostart ohne Einschalten',
  /Kein Autostart ohne ausdrückliches Einschalten/
    .test(serverText));
check('Server: nur bei Bedarf einschalten',
  /nur bei Bedarf/.test(serverText));
check('Server: Hotspot unterwegs Schritt für Schritt',
  /Auch über Hotspot\/mobile Daten erlauben/.test(serverText) &&
  /Laptop mit dem Hotspot/.test(serverText) &&
  /mobiles Datenvolumen/.test(serverText) &&
  /PIN bleibt Pflicht/.test(serverText) &&
  /Server in DruckWerk und Hotspot/.test(serverText));
check('Suche „Hotspot“ findet Lokaler Server',
  finds('Hotspot', 'lokaler-server'));
check('HA: unterwegs Fern-https/WireGuard',
  (() => { const t = manual.manualChapterText(
      manual.manualChapterById('home-assistant'));
    return /WireGuard/.test(t) && /Fern-Adresse/.test(t) &&
      /zuhause oder über fern/.test(t); })());
check('Server: Akku/Wärme/Hintergrund-Beendung erwähnt',
  /Akku/.test(serverText) && /Wärme/.test(serverText) &&
  /beendet/.test(serverText));

/* Keine Secret-Muster/Tokens in den Texten */
const allText = chapters.map(c =>
  manual.manualChapterText(c)).join('\n');
const secretPatterns = [
  ['JWT', /eyJ[A-Za-z0-9_-]{10,}/],
  ['Bearer-Token', /Bearer\s+[A-Za-z0-9._-]{10,}/i],
  ['langer Hex-String', /\b[0-9a-fA-F]{32,}\b/],
  ['langer Base64-String', /[A-Za-z0-9+/]{40,}={0,2}/],
  ['Private Key', /BEGIN [A-Z ]*PRIVATE KEY/],
  ['AWS-Key', /AKIA[0-9A-Z]{16}/],
  ['GitHub-Token', /gh[pousr]_[A-Za-z0-9]{20,}/],
  ['API-Key-Muster', /\bsk-[A-Za-z0-9]{20,}/],
  ['Passwort-Zuweisung', /(passwort|password|token|secret)\s*[:=]\s*\S+/i],
  ['Zugangscode-Wert', /zugangscode\s*[:=]\s*\S+/i]
];
secretPatterns.forEach(([name, re]) => {
  check('Kein Secret-Muster: ' + name, !re.test(allText));
});

/* Darstellung: Inhaltsverzeichnis + Kapitel + Suche */
const toc = manual.manualTocHtml('');
check('TOC: Suchfeld vorhanden',
  toc.indexOf('id="manual-search"') >= 0);
check('TOC: alle 15 Kapitel verlinkt',
  chapters.every(c =>
    toc.indexOf('#/handbuch/' + c.id) >= 0 &&
    toc.indexOf(c.title) >= 0));
check('TOC: Version 2.10.16 sichtbar', toc.indexOf('2.10.16') >= 0);
const chapterHtml = manual.manualChapterHtml('slicer');
check('Kapitel: Zurück-Knopf und Inhalt',
  chapterHtml.indexOf('id="back"') >= 0 &&
  chapterHtml.indexOf('‹ Handbuch') >= 0 &&
  chapterHtml.indexOf('Brim') >= 0);
check('Kapitel: Vor/Zurück-Navigation',
  chapterHtml.indexOf('#/handbuch/erste-schritte') >= 0 &&
  chapterHtml.indexOf('#/handbuch/generator') >= 0);
check('Unbekanntes Kapitel: ehrliche Meldung statt Absturz',
  manual.manualChapterHtml('gibts-nicht')
    .indexOf('gibt es nicht') >= 0);
check('Suche Modi findet Modi-Kapitel',
  manual.manualSearch('Maximal').some(h => h.id === 'modi') &&
  manual.manualChapterHtml('modi').indexOf('525') >= 0 &&
  manual.manualChapterHtml('modi')
    .indexOf('nur in den Einstellungen') >= 0);
check('Such-Treffer-HTML nennt Kapitel',
  manual.manualSearchHtml('PIN').indexOf('Lokaler Server') >= 0);
check('Render-Funktionen exportiert',
  typeof manual.renderManual === 'function' &&
  typeof manual.renderManualChapter === 'function');

if (failures) {
  console.log(failures + ' Fehler');
  process.exit(1);
}
console.log('Alle Handbuch-Tests ok');
