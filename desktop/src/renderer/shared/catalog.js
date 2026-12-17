'use strict';
/* DruckWerk Filament-Katalog (persönliche App, nur Anycubic):
   Die Drucker sind fest des Nutzers drei Anycubic-Modelle
   (slicer-presets.js: Kobra S1 Combo, Kobra 3 V2, i3 Mega S) –
   es gibt keinen Drucker-Katalog und keine fremden Druckermarken.
   Hier stehen nur Filamenttypen und Filamentprofile.
   Filament-Startwerte aus generischen Orca-Profilen
   (Generic @System) und Hersteller-Richtwerten; Markenprodukte
   fremder Druckerhersteller sind entfernt, reine
   Filamentmarken und Anycubic bleiben. */

var CATALOG_NOZZLES = [0.2, 0.25, 0.4, 0.6, 0.8];

/* [Typ, Düse, Bett, LüfterMin, LüfterMax, Flow, MaxVol,
   Dichte, Schrumpf %, Hinweis-Flags] */
var CATALOG_FILAMENT_TYPES = [
['PLA',210,60,100,100,0.98,15,1.24,100,''],
['PLA+',215,60,100,100,0.98,15,1.24,100,''],
['PLA Silk',215,60,80,100,0.97,10,1.24,100,''],
['PLA Matte',215,60,100,100,0.98,12,1.24,100,''],
['PLA High Speed',220,60,100,100,0.98,25,1.24,100,''],
['PLA-CF',215,60,60,100,0.96,12,1.30,100,'hardened'],
['PLA Wood',200,60,80,100,0.98,8,1.15,100,'clog'],
['PLA Metal',210,60,80,100,0.98,10,1.60,100,'hardened'],
['PLA Glow',215,60,100,100,0.98,12,1.28,100,'hardened'],
['PETG',240,80,40,90,0.94,10,1.27,100,''],
['PETG High Speed',250,80,50,100,0.95,18,1.27,100,''],
['PETG-CF',250,80,40,80,0.94,10,1.32,100,'hardened'],
['PET',260,80,40,80,0.95,10,1.38,100,'dry'],
['PET-CF',270,90,30,70,0.94,9,1.42,100,'hardened dry'],
['ABS',255,100,10,80,0.95,12,1.04,99.3,'enclosed fumes'],
['ABS-CF',260,100,10,60,0.94,11,1.12,99.5,'enclosed hardened fumes'],
['ASA',260,100,10,80,0.95,12,1.07,99.4,'enclosed fumes'],
['ASA-CF',265,105,10,60,0.94,11,1.15,99.6,'enclosed hardened fumes'],
['HIPS',240,100,10,60,0.96,10,1.04,99.3,'enclosed support'],
['TPU 95A',225,50,100,100,1.00,3.2,1.21,100,'flex'],
['TPU 85A',220,45,100,100,1.00,2.2,1.18,100,'flex'],
['TPE',220,45,100,100,1.00,2.0,1.15,100,'flex'],
['PA (Nylon)',260,80,0,50,0.96,8,1.14,99.5,'dry enclosed'],
['PA-CF',270,90,0,40,0.94,8,1.30,99.7,'dry enclosed hardened'],
['PA-GF',270,90,0,40,0.94,8,1.35,99.7,'dry enclosed hardened'],
['PA12',250,80,0,50,0.96,8,1.02,99.5,'dry'],
['PC',280,110,0,50,0.96,9,1.20,99.6,'dry enclosed'],
['PC-CF',285,110,0,40,0.94,8,1.28,99.7,'dry enclosed hardened'],
['PP',240,90,20,60,0.96,8,0.90,98.5,'adhesion'],
['POM',240,110,0,40,0.96,7,1.41,98.0,'fumes enclosed'],
['PVA',210,60,80,100,0.98,6,1.23,100,'dry support'],
['BVOH',215,60,80,100,0.98,6,1.30,100,'dry support'],
['Breakaway Support',220,60,80,100,0.98,8,1.20,100,'support'],
['CPE',255,80,30,70,0.95,10,1.27,99.8,''],
['PEEK',400,140,0,30,0.95,6,1.32,99.2,'hightemp enclosed dry'],
['PEKK',380,140,0,30,0.95,6,1.32,99.3,'hightemp enclosed dry'],
['PEI (Ultem)',370,150,0,30,0.95,6,1.27,99.5,'hightemp enclosed dry'],
['PPS',320,120,0,40,0.95,7,1.35,99.6,'hightemp enclosed'],
['PPS-CF',330,120,0,30,0.94,7,1.45,99.7,'hightemp enclosed hardened'],
['PVDF',260,100,0,40,0.95,6,1.78,98.8,'fumes enclosed'],
['ESD PLA',215,60,80,100,0.97,10,1.30,100,'hardened'],
['Conductive PLA',215,60,80,100,0.97,8,1.35,100,'hardened'],
['PVB',215,75,60,100,0.97,9,1.09,100,'smooth'],
['Flex PLA',220,60,80,100,0.98,6,1.20,100,'flex']
];

/* Markenprodukte: [Marke, [[Produkt, Typ, Temp-Offset, Bett-Offset]]]
   Werte aus Typ-Startwerten abgeleitet, wo kein offenes
   Markenprofil vorliegt – im UI als „abgeleitet“ markiert. */
var CATALOG_FILAMENT_BRAND_ROWS = [
['Anycubic',[['PLA','PLA',0,0],['PETG','PETG',10,-10],['ABS','ABS',0,0],['TPU','TPU 95A',0,0],['PLA Silk','PLA Silk',0,0],['High Speed PLA','PLA High Speed',0,0],['PLA Matte','PLA Matte',0,0]]],
['eSUN',[['PLA+','PLA+',5,0],['PETG','PETG',0,0],['ABS+','ABS',0,0],['TPU-95A','TPU 95A',0,0],['ePA-CF','PA-CF',0,0],['PEEK','PEEK',0,0],['PLA Silk','PLA Silk',0,0],['ePLA Matte','PLA Matte',0,0]]],
['Polymaker',[['PolyLite PLA','PLA',0,0],['PolyLite PETG','PETG',0,0],['PolyLite ASA','ASA',0,0],['PolyMax PLA','PLA+',0,0],['PolyMax PC','PC',0,0],['PolyFlex TPU95','TPU 95A',0,0],['PA6-CF','PA-CF',10,0],['PolySupport','Breakaway Support',0,0],['PolySmooth PVB','PVB',0,0]]],
['Sunlu',[['PLA','PLA',0,0],['PLA+','PLA+',0,0],['PETG','PETG',0,0],['ABS','ABS',0,0],['TPU','TPU 95A',0,0],['Silk PLA','PLA Silk',0,0],['PA-CF','PA-CF',0,0],['High Speed PLA','PLA High Speed',0,0]]],
['Overture',[['PLA','PLA',0,0],['PETG','PETG',0,0],['TPU','TPU 95A',0,0],['ABS','ABS',0,0],['ASA','ASA',0,0],['PLA-CF','PLA-CF',0,0],['PLA Matte','PLA Matte',0,0]]],
['Hatchbox',[['PLA','PLA',0,0],['PETG','PETG',0,0],['ABS','ABS',0,0],['TPU','TPU 95A',0,0],['Wood PLA','PLA Wood',0,0],['PLA Matte','PLA Matte',0,0]]],
['MatterHackers',[['Build PLA','PLA',0,0],['Build PETG','PETG',0,0],['Build ABS','ABS',0,0],['NylonX','PA-CF',10,0],['Quantum PLA','PLA Silk',0,0],['Build TPU','TPU 95A',0,0]]],
['Geeetech',[['PLA','PLA',0,0],['PETG','PETG',0,0],['ABS','ABS',0,0],['TPU','TPU 95A',0,0],['Silk PLA','PLA Silk',0,0]]],
['Eryone',[['PLA','PLA',0,0],['PETG','PETG',0,0],['TPU','TPU 95A',0,0],['Silk PLA','PLA Silk',0,0],['PLA Matte','PLA Matte',0,0]]],
['Amolen',[['PLA','PLA',0,0],['PETG','PETG',0,0],['TPU','TPU 95A',0,0],['Silk PLA','PLA Silk',0,0],['Wood PLA','PLA Wood',0,0]]],
['Tinmorry',[['PLA','PLA',0,0],['PETG','PETG',0,0],['TPU','TPU 95A',0,0],['PLA-CF','PLA-CF',0,0]]],
['Kingroon',[['PLA','PLA',0,0],['PETG','PETG',0,0],['TPU','TPU 95A',0,0],['ABS','ABS',0,0]]],
['Jayo',[['PLA','PLA',0,0],['PLA+','PLA+',0,0],['PETG','PETG',0,0],['TPU','TPU 95A',0,0],['Silk PLA','PLA Silk',0,0]]],
['Fiberlogy',[['Easy PLA','PLA',0,0],['Easy PETG','PETG',0,0],['ASA','ASA',0,0],['PA12+CF15','PA-CF',0,0],['FiberFlex 40D','TPU 85A',0,0]]],
['Extrudr',[['PLA NX2','PLA',0,0],['PETG','PETG',0,0],['ASA','ASA',0,0],['TPU Hard','TPU 95A',0,0],['Green-TEC Pro','CPE',0,0]]],
['FormFutura',[['EasyFil PLA','PLA',0,0],['EasyFil PETG','PETG',0,0],['ApolloX ASA','ASA',0,0],['FlexiFil TPU','TPU 95A',0,0],['StoneFil','PLA Metal',0,0]]],
['Fillamentum',[['PLA Extrafill','PLA',0,0],['PETG Extrafill','PETG',0,0],['ASA Extrafill','ASA',0,0],['Nylon CF15','PA-CF',0,0],['Flexfill TPU 98A','TPU 95A',5,0]]],
['Spectrum',[['PLA Premium','PLA',0,0],['PETG Premium','PETG',0,0],['ASA 275','ASA',0,0],['PA6 Low Warp','PA (Nylon)',0,0],['S-Flex 90A','TPU 85A',5,0]]],
['Devil Design',[['PLA','PLA',0,0],['PETG','PETG',0,0],['ABS+','ABS',0,0],['ASA','ASA',0,0],['TPU','TPU 95A',0,0]]],
['AzureFilm',[['PLA','PLA',0,0],['PETG','PETG',0,0],['ASA','ASA',0,0],['TPU','TPU 95A',0,0],['PLA Silk','PLA Silk',0,0]]],
['Rosa3D',[['PLA Starter','PLA',0,0],['PETG Standard','PETG',0,0],['ASA','ASA',0,0],['TPU','TPU 95A',0,0]]],
['3DJake',[['ecoPLA','PLA',0,0],['nicePETG','PETG',0,0],['niceABS','ABS',0,0],['TPU A95','TPU 95A',0,0],['ASA','ASA',0,0]]],
['Taulman',[['Nylon 645','PA (Nylon)',0,0],['Alloy 910','PA (Nylon)',5,0],['Bridge Nylon','PA (Nylon)',0,0],['T-Glase PET','PET',0,0]]],
['NinjaTek',[['NinjaFlex','TPU 85A',5,0],['Cheetah','TPU 95A',0,0],['Armadillo','TPU 95A',10,0],['Eel','Conductive PLA',0,0]]],
['3DXTech',[['CarbonX PA6+CF','PA-CF',10,0],['CarbonX PETG+CF','PETG-CF',0,0],['PEEK','PEEK',0,0],['PEKK','PEKK',0,0],['Ultem 1010','PEI (Ultem)',0,0]]],
['BASF Ultrafuse',[['PLA','PLA',0,0],['PETG','PETG',0,0],['ABS','ABS',0,0],['PAHT CF15','PA-CF',15,0],['PP GF30','PP',10,0],['TPU 64D','TPU 95A',15,0]]],
['igus',[['iglidur I150','PLA',10,0],['iglidur I180','PETG',10,0],['iglidur I3000','PEEK',0,0]]],
['Recreus',[['FilaFlex 82A','TPU 85A',0,0],['FilaFlex 95A','TPU 95A',0,0],['PLA','PLA',0,0],['PETG','PETG',0,0]]]
];

function catalogSlug(s) {
  return String(s || '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss').replace(/\+/g, '-plus').replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function catalogTypeObject(row) {
  return { id: 'gen-' + catalogSlug(row[0]), brand: 'Generisch',
    product: row[0], label: 'Generisch ' + row[0], type: row[0],
    nozzle: row[1], bed: row[2], fanMin: row[3], fanMax: row[4],
    flow: row[5], maxVol: row[6], density: row[7],
    shrink: row[8], flags: row[9] || '', quality: 'generisch' };
}
var CATALOG_TYPE_BY_ID = {};
var FILAMENT_CATALOG = CATALOG_FILAMENT_TYPES.map(function (row) {
  var t = catalogTypeObject(row);
  CATALOG_TYPE_BY_ID[t.type] = t;
  return t;
});
CATALOG_FILAMENT_BRAND_ROWS.forEach(function (brandRow) {
  brandRow[1].forEach(function (prod) {
    var base = CATALOG_TYPE_BY_ID[prod[1]];
    if (!base) return;
    FILAMENT_CATALOG.push({
      id: catalogSlug(brandRow[0] + '-' + prod[0]),
      brand: brandRow[0], product: prod[0],
      label: brandRow[0] + ' ' + prod[0], type: prod[1],
      nozzle: base.nozzle + (prod[2] || 0),
      bed: base.bed + (prod[3] || 0),
      fanMin: base.fanMin, fanMax: base.fanMax,
      flow: base.flow, maxVol: base.maxVol,
      density: base.density, shrink: base.shrink,
      flags: base.flags, quality: 'abgeleitet'
    });
  });
});
var FILAMENT_BY_ID = {};
FILAMENT_CATALOG.forEach(function (f) { FILAMENT_BY_ID[f.id] = f; });

function catalogEngineFilamentType(entry) {
  var t = typeof entry === 'string' ? entry : (entry && entry.type) || 'PETG';
  var map = { 'PLA+':'PLA', 'PLA Silk':'PLA', 'PLA Matte':'PLA',
    'PLA High Speed':'PLA', 'PLA Wood':'PLA', 'PLA Metal':'PLA',
    'PLA Glow':'PLA', 'PETG High Speed':'PETG', 'TPU 95A':'TPU',
    'TPU 85A':'TPU', 'PA (Nylon)':'PA', 'PEI (Ultem)':'PEI',
    'Breakaway Support':'PLA', 'ESD PLA':'PLA',
    'Conductive PLA':'PLA', 'Flex PLA':'PLA' };
  return map[t] || t;
}
function filamentCatalogValues(entry, retraction) {
  var e = typeof entry === 'string' ? FILAMENT_BY_ID[entry] : entry;
  if (!e) e = CATALOG_TYPE_BY_ID.PETG;
  var r = String(retraction || '0.8');
  return {
    filament_type: catalogEngineFilamentType(e),
    curr_bed_type: 'High Temp Plate',
    bed_type: 'High Temp Plate',
    nozzle_temperature: String(e.nozzle),
    nozzle_temperature_initial_layer: String(e.nozzle),
    hot_plate_temp: String(e.bed),
    hot_plate_temp_initial_layer: String(e.bed),
    textured_plate_temp: String(e.bed),
    textured_plate_temp_initial_layer: String(e.bed),
    cool_plate_temp: String(e.bed),
    cool_plate_temp_initial_layer: String(e.bed),
    engineering_plate_temp: String(e.bed),
    engineering_plate_temp_initial_layer: String(e.bed),
    fan_min_speed: String(e.fanMin),
    fan_max_speed: String(e.fanMax),
    overhang_fan_speed: String(e.fanMax),
    enable_overhang_bridge_fan: '1',
    close_fan_the_first_x_layers: e.fanMin >= 80 ? '1' : '3',
    full_fan_speed_layer: '0',
    slow_down_layer_time: e.maxVol <= 4 ? '12' : '8',
    slow_down_min_speed: '15',
    filament_flow_ratio: String(e.flow),
    enable_pressure_advance: '0', pressure_advance: '0.04',
    filament_max_volumetric_speed: String(e.maxVol),
    filament_retraction_length: r,
    filament_retraction_speed: e.flags.indexOf('flex') >= 0
      ? '25' : '35',
    filament_diameter: '1.75',
    filament_density: String(e.density),
    filament_shrink: String(e.shrink)
  };
}
function catalogFilamentsMap(retraction) {
  var out = {};
  CATALOG_FILAMENT_TYPES.forEach(function (row) {
    var t = CATALOG_TYPE_BY_ID[row[0]];
    out[row[0]] = { engineName: 'Generic ' + row[0] + ' @System',
      values: filamentCatalogValues(t, retraction) };
  });
  return out;
}
function filamentWarnings(entry, printer) {
  var e = typeof entry === 'string' ? FILAMENT_BY_ID[entry] : entry;
  if (!e) return [];
  var out = [], f = e.flags || '';
  if (f.indexOf('enclosed') >= 0 && printer && !printer.enclosed) {
    out.push(e.type + ' braucht einen geschlossenen Drucker ' +
      '(Verzug/Risse).');
  }
  if (f.indexOf('hardened') >= 0) {
    out.push('Abrasives Filament: gehärtete Düse nötig.');
  }
  if (f.indexOf('dry') >= 0) {
    out.push('Filament vorher trocknen, sonst Blasen/Stringing.');
  }
  if (f.indexOf('hightemp') >= 0) {
    out.push('Hochtemperatur-Filament: Drucker muss ' + e.nozzle +
      ' °C Düse und ' + e.bed + ' °C Bett schaffen.');
  }
  if (f.indexOf('fumes') >= 0) {
    out.push('Dämpfe: gut lüften / Absaugung nutzen.');
  }
  if (f.indexOf('flex') >= 0) {
    out.push('Flexibles Filament: langsam drucken, ' +
      'Retraction klein halten.');
  }
  if (f.indexOf('support') >= 0) {
    out.push('Stützmaterial: nur mit zweitem Extruder/ACE ' +
      'sinnvoll, löslich bzw. abbrechbar.');
  }
  if (f.indexOf('adhesion') >= 0) {
    out.push('Haftung schwierig: passende Platte/Kleber nutzen.');
  }
  if (f.indexOf('clog') >= 0) {
    out.push('Verstopfungsgefahr: Düse 0,6 mm oder größer ' +
      'empfohlen.');
  }
  return out;
}
function catalogSearchPrinters(list, q, opts) {
  opts = opts || {};
  var query = String(q || '').toLowerCase();
  var favs = opts.favorites || [];
  return (list || []).filter(function (p) {
    if (opts.brand && p.brand !== opts.brand) return false;
    if (opts.minBed && Math.min(p.bedW || 0, p.bedD || 0) <
        opts.minBed) return false;
    if (opts.favoritesOnly && favs.indexOf(p.key) < 0) return false;
    if (!query) return true;
    return (p.brand + ' ' + p.label + ' ' + (p.model || ''))
      .toLowerCase().indexOf(query) >= 0;
  }).sort(function (a, b) {
    var fa = favs.indexOf(a.key) >= 0 ? 0 : 1;
    var fb = favs.indexOf(b.key) >= 0 ? 0 : 1;
    if (fa !== fb) return fa - fb;
    return a.label.localeCompare(b.label);
  });
}
function catalogSearchFilaments(q, opts) {
  opts = opts || {};
  var query = String(q || '').toLowerCase();
  var favs = opts.favorites || [];
  var list = (opts.list || FILAMENT_CATALOG).filter(function (f) {
    if (opts.type && f.type !== opts.type) return false;
    if (opts.brand && f.brand !== opts.brand) return false;
    if (opts.maxTemp && f.nozzle > opts.maxTemp) return false;
    if (opts.favoritesOnly && favs.indexOf(f.id) < 0) return false;
    if (!query) return true;
    return (f.brand + ' ' + f.product + ' ' + f.type)
      .toLowerCase().indexOf(query) >= 0;
  });
  return list.sort(function (a, b) {
    var fa = favs.indexOf(a.id) >= 0 ? 0 : 1;
    var fb = favs.indexOf(b.id) >= 0 ? 0 : 1;
    if (fa !== fb) return fa - fb;
    return a.label.localeCompare(b.label);
  });
}
function catalogBrands(list) {
  var out = [];
  (list || []).forEach(function (x) {
    if (out.indexOf(x.brand) < 0) out.push(x.brand);
  });
  return out.sort();
}
function validateCustomFilament(cfg) {
  cfg = cfg || {};
  if (!String(cfg.label || '').trim()) {
    return 'Bitte Namen für das eigene Filament eintragen.';
  }
  if (!CATALOG_TYPE_BY_ID[cfg.type]) {
    return 'Bitte Filamenttyp wählen.';
  }
  var n = Number(cfg.nozzle), b = Number(cfg.bed);
  if (!(n >= 140 && n <= 500) || !(b >= 0 && b <= 200)) {
    return 'Bitte Temperaturen prüfen (Düse 140–500 °C, ' +
      'Bett 0–200 °C).';
  }
  return null;
}
function customFilamentObject(cfg) {
  var base = CATALOG_TYPE_BY_ID[cfg.type] ||
    CATALOG_TYPE_BY_ID.PETG;
  var label = String(cfg.label).trim();
  return {
    id: 'custom-' + catalogSlug(label),
    brand: String(cfg.brand || 'Eigen').trim() || 'Eigen',
    product: label, label: label, type: cfg.type,
    nozzle: Number(cfg.nozzle), bed: Number(cfg.bed),
    fanMin: base.fanMin, fanMax: base.fanMax,
    flow: Number(cfg.flow || base.flow),
    maxVol: Number(cfg.maxVol || base.maxVol),
    density: Number(cfg.density || base.density),
    shrink: base.shrink, flags: base.flags, quality: 'eigen'
  };
}
function catalogCounts() {
  return {
    printers: 3,
    printerBrands: 1,
    nozzleVariantsPerPrinter: CATALOG_NOZZLES.length,
    filamentTypes: CATALOG_FILAMENT_TYPES.length,
    filamentProfiles: FILAMENT_CATALOG.length,
    filamentBrands: catalogBrands(FILAMENT_CATALOG).length
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CATALOG_NOZZLES: CATALOG_NOZZLES,
    CATALOG_FILAMENT_TYPES: CATALOG_FILAMENT_TYPES,
    FILAMENT_CATALOG: FILAMENT_CATALOG,
    FILAMENT_BY_ID: FILAMENT_BY_ID,
    CATALOG_TYPE_BY_ID: CATALOG_TYPE_BY_ID,
    catalogSlug: catalogSlug,
    catalogEngineFilamentType: catalogEngineFilamentType,
    filamentCatalogValues: filamentCatalogValues,
    catalogFilamentsMap: catalogFilamentsMap,
    filamentWarnings: filamentWarnings,
    catalogSearchPrinters: catalogSearchPrinters,
    catalogSearchFilaments: catalogSearchFilaments,
    catalogBrands: catalogBrands,
    validateCustomFilament: validateCustomFilament,
    customFilamentObject: customFilamentObject,
    catalogCounts: catalogCounts
  };
}
