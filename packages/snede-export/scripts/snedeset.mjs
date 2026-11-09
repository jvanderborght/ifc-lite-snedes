/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * @unwired-by-design development harness: one reusable set of sections with
 * element tags, applied to several models; one DXF sheet per model.
 *
 *   node scripts/snedeset.mjs <set.json> <out-dir> <model.ifc> [<model.ifc> ...] [--hoogtes]
 *
 * set.json:
 *   {
 *     "snedes": [ { "naam": "B", "vlak": "z=1000", "tags": "^00" }, ... ],   // tags: regex on element name
 *     // or per section "oorsprong": [0, 0, 1000], "normaal": [0, 0, -1] (IFC world mm, view
 *     // direction): then the same file also loads in the viewer's Sections panel ("load list").
 *     "sjabloon": "@(Name)[ / MV: @(Additional information.Information|Description)]",
 *     "teksthoogte": 150, "diepte": 0, "tussenruimte": 10000, "plannen": "rij",
 *     "hoogtegroepen": { "ankers": "TIE DOWN" },                            // --hoogtes: regex on part name
 *     "assen": { "overstek": 1000, "straal": 300, "teksthoogte": 250 }      // IfcGrid axes on plans; false = none
 *   }
 *   A section can tag every part instead of every element, with a value from other models of
 *   the project (same origin; matched on part name + centre within "tolerantie" mm):
 *     { "naam": "SR", ..., "tags": "^SR", "perOnderdeel": { "onderdeelnaam": "^STELREGEL",
 *       "veld": "Data.Position number", "bronmap": "<dir>", "bronpatroon": "^live_hsx_w\\d", "tolerantie": 20 } }
 *   Stacked parts in one label: instead of "onderdeelnaam", "groepen": [{ "label": "SR1", "onderdeelnaam":
 *   "^STELREGEL 1" }, { "label": "SR2", ... }] and "samenvoegen": 150 (max. plan distance in mm); the
 *   first group's parts carry the tag (so the section must cut those), lines read "SR1: 606".
 *   {
 *   }
 *
 * --hoogtes: no DXF; prints the Z range (mm) of the elements each section
 * tags and of the parts in "hoogtegroepen", to choose the section heights.
 */

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { GeometryProcessor } from '@ifc-lite/geometry';
import { IfcParser } from '@ifc-lite/parser';
import {
  exporteer, koppelWaarden, leesAssen, onderdeelMiddens, propertyWaarde, tagElementen, tagPerOnderdeel,
  vanRenderPunt, verslagAlsTekst, vlakUitTekst, voegSamen,
} from '../dist/index.js';

const args = process.argv.slice(2);
const hoogtes = args.includes('--hoogtes');
if (hoogtes) args.splice(args.indexOf('--hoogtes'), 1);
const [setPad, uitMap, ...modellen] = args;
if (!setPad || !uitMap || !modellen.length) {
  console.error('gebruik: snedeset <set.json> <uitmap> <model.ifc> [...] [--hoogtes]');
  process.exit(2);
}
const set = JSON.parse(await readFile(setPad, 'utf8'));
const diepte = Number(set.diepte ?? 0);
// Either "vlak": "z=1000", or "oorsprong" + "normaal" (IFC world mm; the format the viewer's Sections panel also loads).
const vlakken = set.snedes.map((s) => (s.vlak
  ? vlakUitTekst(`${s.naam}:${s.vlak}`, s.diepte ?? diepte)
  : {
    naam: s.naam,
    oorsprong: { x: s.oorsprong[0], y: s.oorsprong[1], z: s.oorsprong[2] },
    normaal: { x: s.normaal[0], y: s.normaal[1], z: s.normaal[2] },
    diepte: s.diepte ?? diepte,
  }));
const perSnede = Object.fromEntries(set.snedes.filter((s) => s.tags).map((s) => [s.naam, s.tags]));
await mkdir(uitMap, { recursive: true });

function zBereik(meshes, info, ids) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const m of meshes) {
    if (!ids.has(m.expressId)) continue;
    const p = m.positions;
    const o = m.origin ?? [0, 0, 0];      // per-element local frame (MeshData.origin)
    for (let i = 0; i < p.length; i += 3) {
      const z = vanRenderPunt({ x: p[i] + o[0], y: p[i + 1] + o[1], z: p[i + 2] + o[2] }, info).z * 1000;
      lo = Math.min(lo, z); hi = Math.max(hi, z);
    }
  }
  return Number.isFinite(lo) ? `${Math.round(lo)} .. ${Math.round(hi)}` : '(geen geometrie)';
}

async function laad(pad) {
  const bytes = new Uint8Array(await readFile(pad));
  const store = await new IfcParser().parseColumnar(bytes.buffer.slice(0));
  const gp = new GeometryProcessor();
  await gp.init();
  const resultaat = await gp.process(bytes);
  gp.dispose();
  return { store, resultaat };
}

/** Parts named like `regel.onderdeelnaam` with their centre and `regel.veld`, from every source model. */
const bronCache = new Map();
async function bronOnderdelen(regel) {
  const sleutel = JSON.stringify(regel);
  if (bronCache.has(sleutel)) return bronCache.get(sleutel);
  const re = new RegExp(regel.onderdeelnaam);
  const [pset, eigenschap] = [regel.veld.slice(0, regel.veld.lastIndexOf('.')), regel.veld.slice(regel.veld.lastIndexOf('.') + 1)];
  const paden = (await readdir(regel.bronmap, { recursive: true }))
    .filter((p) => p.toLowerCase().endsWith('.ifc') && new RegExp(regel.bronpatroon ?? '.').test(basename(p)))
    .map((p) => join(regel.bronmap, p));
  const uit = [];
  for (const pad of paden) {
    const { store, resultaat } = await laad(pad);
    const ids = new Set(resultaat.meshes.map((m) => m.expressId).filter((id) => re.test(store.entities.getName(id))));
    const plekken = onderdeelMiddens(resultaat.meshes, resultaat.coordinateInfo, ids, (id) => store.entities.getName(id));
    for (const p of plekken) uit.push({ ...p, waarde: propertyWaarde(store.getProperties(p.id), pset, eigenschap) });
    console.log(`  bron ${basename(pad)}: ${plekken.length} onderdelen '${regel.onderdeelnaam}'`);
  }
  bronCache.set(sleutel, uit);
  return uit;
}

for (const pad of modellen) {
  const t0 = performance.now();
  const { store, resultaat } = await laad(pad);
  const onderdelen = tagElementen(store, set.sjabloon ? { sjabloon: set.sjabloon } : {});
  const assen = leesAssen(store);
  console.log(`== ${basename(pad)}: ${resultaat.meshes.length} meshes, ${new Set([...onderdelen.values()].map((e) => e.elementId)).size} elementen met tag`);

  if (hoogtes) {
    for (const [naam, patroon] of Object.entries(perSnede)) {
      const re = new RegExp(patroon);
      const ids = new Set([...onderdelen].filter(([, e]) => re.test(e.naam)).map(([id]) => id));
      const namen = new Set([...onderdelen.values()].filter((e) => re.test(e.naam)).map((e) => e.naam));
      console.log(`  snede ${naam} (tags ${patroon}): ${namen.size} elementen, z ${zBereik(resultaat.meshes, resultaat.coordinateInfo, ids)}`);
    }
    for (const [naam, patroon] of Object.entries(set.hoogtegroepen ?? {})) {
      const re = new RegExp(patroon);
      const ids = new Set(resultaat.meshes.map((m) => m.expressId).filter((id) => re.test(store.entities.getName(id))));
      console.log(`  groep ${naam} (onderdeelnaam ${patroon}): ${ids.size} onderdelen, z ${zBereik(resultaat.meshes, resultaat.coordinateInfo, ids)}`);
    }
    continue;
  }

  // Sections with one tag per part, its value matched from the source models (e.g. position numbers).
  const onderdelenPerSnede = {};
  for (const s of set.snedes.filter((x) => x.perOnderdeel)) {
    const { groepen: g, ...regel } = s.perOnderdeel;
    const groepen = [];
    for (const { label, onderdeelnaam } of g ?? [{ label: '', onderdeelnaam: regel.onderdeelnaam }]) {
      const re = new RegExp(onderdeelnaam);
      const ids = new Set([...onderdelen.keys()].filter((id) => re.test(store.entities.getName(id))));
      const plekken = onderdeelMiddens(resultaat.meshes, resultaat.coordinateInfo, ids, (id) => store.entities.getName(id));
      const waarden = koppelWaarden(plekken, await bronOnderdelen({ ...regel, onderdeelnaam }), regel.tolerantie ?? 20);
      groepen.push({ label, plekken, waarden });
      console.log(`  snede ${s.naam}: ${waarden.size} van ${plekken.length} onderdelen '${onderdeelnaam}' gekoppeld`);
    }
    // One group without a label: the bare value; else "label: value" lines, stacked parts in one tag.
    const teksten = groepen.length === 1 && !groepen[0].label ? groepen[0].waarden : voegSamen(groepen, regel.samenvoegen ?? 150);
    onderdelenPerSnede[s.naam] = tagPerOnderdeel(onderdelen, teksten);
    console.log(`  snede ${s.naam}: ${teksten.size} labels`);
  }

  const { dxf, verslag } = await exporteer(resultaat.meshes, resultaat.coordinateInfo, vlakken, {
    blad: { plannen: set.plannen ?? 'rij', tussenruimte: set.tussenruimte ?? 10000 },
    annotatie: { teksthoogte: set.titelhoogte ?? 500, driehoek: set.driehoek ?? 500 },
    dxf: { eenheid: 'mm' },
    herstel: [{ store, idOffset: 0 }],
    tags: { onderdelen, perSnede, onderdelenPerSnede, teksthoogte: set.teksthoogte ?? 150 },
    assen: set.assen === false ? undefined : { lijnen: assen.lijnen, ...(set.assen ?? {}) },
  });
  if (assen.overgeslagen) console.log(`  ${assen.overgeslagen} assenstelsel(s) met eigen plaatsing overgeslagen`);
  const uit = join(uitMap, basename(pad).replace(/\.ifc$/i, '') + '.dxf');
  await writeFile(uit, dxf, 'utf8');
  const tags = (dxf.match(/\nWANDTAG\n/g) ?? []).length;
  console.log(verslagAlsTekst(verslag));
  console.log(`-> ${uit} (${Math.round((performance.now() - t0) / 1000)} s, tag-entiteiten op WANDTAG: ${tags})`);
}
