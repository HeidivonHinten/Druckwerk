'use strict';
/* Modellbibliotheken-Bündelung, ehrlich und regelkonform:
   - Printables: öffentliche GraphQL-API (api.printables.com), sparsam + Cache.
   - MakerWorld, Thingiverse, MyMiniFactory, Cults3D, Thangs, GrabCAD:
     keine freie öffentliche API ohne Konto/Schlüssel -> offizielle Suche
     im Browser öffnen, Download dort, Import in DruckWerk.
   Kein Scraping, keine Login-/Bezahl-Umgehung. */
const cache = new Map();
async function printablesSearch(query, limit = 24) {
  query = String(query || '').trim().replace(/\s+/g, ' ');
  if (!query) return [];
  limit = Math.max(1, Math.min(50, Number(limit) || 24));
  const key = 'printables:' + query.toLowerCase();
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.data;
  const gql = `query($q:String!,$limit:Int){searchPrints2(query:$q,limit:$limit){items{
    id name downloadCount likesCount datePublished
    user{publicUsername} license{name} image{filePath} category{name}}}}`;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 12000);
  let res;
  try {
    res = await fetch('https://api.printables.com/graphql/', {
      method: 'POST', signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', 'User-Agent': 'DruckWerk/1.8 (Desktop)' },
      body: JSON.stringify({ query: gql, variables: { q: query, limit } })
    });
  } catch (e) {
    throw new Error(e && e.name === 'AbortError'
      ? 'Printables antwortet gerade nicht (Zeitüberschreitung). Internet prüfen oder oben eine andere Plattform öffnen.'
      : 'Printables nicht erreichbar. Internet prüfen oder oben eine andere Plattform öffnen.');
  }
  if (!res.ok) { clearTimeout(timer); throw new Error('Printables-API antwortet gerade nicht (' + res.status + ').'); }
  let data;
  try { data = await res.json(); }
  catch { throw new Error('Printables hat keine lesbaren Daten geschickt. Bitte erneut versuchen.'); }
  finally { clearTimeout(timer); }
  if (Array.isArray(data.errors) && data.errors.length)
    throw new Error('Printables-API: ' +
      String((data.errors[0] && data.errors[0].message) || 'Fehler'));
  const items = (((data.data || {}).searchPrints2 || {}).items || []).map(p => ({
    source: 'Printables', id: 'printables-' + p.id, name: p.name,
    author: p.user ? p.user.publicUsername : '',
    license: p.license ? p.license.name : 'Lizenz auf der Seite prüfen',
    downloads: p.downloadCount || 0, likes: p.likesCount || 0,
    date: p.datePublished || '', category: p.category ? p.category.name : '',
    format: 'STL/3MF (auf der Seite)',
    image: p.image && p.image.filePath
      ? 'https://media.printables.com/' + p.image.filePath.replace(/^\//, '') : '',
    url: 'https://www.printables.com/model/' + p.id,
    direct: true
  }));
  if (cache.size > 60) cache.clear();
  cache.set(key, { at: Date.now(), data: items });
  return items;
}
const SOURCES = [
  { id: 'printables', name: 'Printables', mode: 'direkt',
    note: 'Direkt durchsuchbar über öffentliche API. Download auf der Modellseite, Lizenz wird angezeigt.' },
  { id: 'makerworld', name: 'MakerWorld', mode: 'browser',
    note: 'Keine freie API – offizielle Suche im Browser, Download dort mit Konto.' },
  { id: 'thingiverse', name: 'Thingiverse', mode: 'browser',
    note: 'API nur mit eigenem Schlüssel – Suche im Browser, Lizenz je Modell.' },
  { id: 'myminifactory', name: 'MyMiniFactory', mode: 'browser',
    note: 'API nur mit Schlüssel, Kauf-Modelle nur dort – Suche im Browser.' },
  { id: 'cults3d', name: 'Cults3D', mode: 'browser',
    note: 'API nur mit Konto – Suche im Browser, Kauf/Download nur dort.' },
  { id: 'thangs', name: 'Thangs', mode: 'browser',
    note: 'Meta-Suchmaschine – Suche im Browser.' },
  { id: 'grabcad', name: 'GrabCAD', mode: 'browser',
    note: 'CAD-Bibliothek – Suche im Browser, Lizenz je Modell.' }
];
function dedupe(items) {
  const seen = new Map(), out = [];
  for (const it of items) {
    const k = it.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (seen.has(k)) { seen.get(k).alsoOn = [...(seen.get(k).alsoOn || []), it.source]; continue; }
    seen.set(k, it); out.push(it);
  }
  return out;
}
module.exports = { printablesSearch, SOURCES, dedupe };
