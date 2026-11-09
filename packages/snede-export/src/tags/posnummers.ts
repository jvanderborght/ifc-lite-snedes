/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * One tag per part with a value taken from other models of the same project.
 *
 * hsbCAD numbers parts (position numbers) per drawing: a block drawing can
 * leave them unnumbered (-1) while the drawings it was assembled from carry
 * them. With a shared origin the same part sits at the same place in both, so
 * a part is matched on name and the centre of its geometry.
 */

import type { CoordinateInfo, MeshData } from '@ifc-lite/geometry';
import { vanRenderPunt, type Vec3 } from '../vlak.js';
import type { TagElement } from './elementen.js';

export interface OnderdeelPlek {
  id: number;
  naam: string;
  /** Centre of the part's bounding box, IFC world mm. */
  m: Vec3;
}

/** Bounding-box centre (IFC world mm) of every listed part that has geometry. */
export function onderdeelMiddens(
  meshes: readonly MeshData[], info: CoordinateInfo | undefined,
  ids: ReadonlySet<number>, naamVan: (id: number) => string,
): OnderdeelPlek[] {
  const box = new Map<number, { lo: number[]; hi: number[] }>();
  for (const m of meshes) {
    if (!ids.has(m.expressId)) continue;
    const b = box.get(m.expressId) ?? { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity] };
    const o = m.origin ?? [0, 0, 0];
    const p = m.positions;
    for (let i = 0; i < p.length; i += 3) {
      const w = vanRenderPunt({ x: p[i] + o[0], y: p[i + 1] + o[1], z: p[i + 2] + o[2] }, info);
      const v = [w.x * 1000, w.y * 1000, w.z * 1000];
      for (let k = 0; k < 3; k++) { b.lo[k] = Math.min(b.lo[k], v[k]); b.hi[k] = Math.max(b.hi[k], v[k]); }
    }
    box.set(m.expressId, b);
  }
  return [...box].map(([id, b]) => ({
    id, naam: naamVan(id), m: { x: (b.lo[0] + b.hi[0]) / 2, y: (b.lo[1] + b.hi[1]) / 2, z: (b.lo[2] + b.hi[2]) / 2 },
  }));
}

/**
 * For each target part, the value of the source part with the same name
 * whose centre lies within `tolerantie` mm (the nearest when several do).
 * Empty source values and values listed in `ongeldig` (hsbCAD's -1) are skipped.
 */
export function koppelWaarden(
  doel: readonly OnderdeelPlek[], bron: readonly (OnderdeelPlek & { waarde: string })[],
  tolerantie = 20, ongeldig: readonly string[] = ['-1'],
): Map<number, string> {
  const cel = Math.max(tolerantie, 1);
  const sleutel = (x: number, y: number, z: number): string => `${x},${y},${z}`;
  const rooster = new Map<string, (OnderdeelPlek & { waarde: string })[]>();
  for (const b of bron) {
    if (!b.waarde || ongeldig.includes(b.waarde)) continue;
    const k = sleutel(Math.floor(b.m.x / cel), Math.floor(b.m.y / cel), Math.floor(b.m.z / cel));
    rooster.set(k, [...(rooster.get(k) ?? []), b]);
  }
  const uit = new Map<number, string>();
  for (const d of doel) {
    const [cx, cy, cz] = [Math.floor(d.m.x / cel), Math.floor(d.m.y / cel), Math.floor(d.m.z / cel)];
    let beste: { waarde: string; afstand: number } | null = null;
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      for (const b of rooster.get(sleutel(cx + i, cy + j, cz + k)) ?? []) {
        if (b.naam !== d.naam) continue;
        const afstand = Math.hypot(b.m.x - d.m.x, b.m.y - d.m.y, b.m.z - d.m.z);
        if (afstand <= tolerantie && (!beste || afstand < beste.afstand)) beste = { waarde: b.waarde, afstand };
      }
    }
    if (beste) uit.set(d.id, beste.waarde);
  }
  return uit;
}

/** Axis-aligned plan rectangle, IFC world mm. */
export interface Zone { x0: number; y0: number; x1: number; y1: number }

/** Per group of parts (e.g. the anchors of one dwelling) their plan extents grown by `marge`. */
export function zonesVan(groepen: ReadonlyArray<readonly OnderdeelPlek[]>, marge: number): Zone[] {
  return groepen.filter((g) => g.length).map((g) => ({
    x0: Math.min(...g.map((p) => p.m.x)) - marge, y0: Math.min(...g.map((p) => p.m.y)) - marge,
    x1: Math.max(...g.map((p) => p.m.x)) + marge, y1: Math.max(...g.map((p) => p.m.y)) + marge,
  }));
}

/**
 * Products inside the zones: an element counts as a whole by the centre of
 * all its parts (a wall never ends up half drawn), a part outside any
 * element by its own centre.
 */
export function binnenZones(
  plekken: readonly OnderdeelPlek[], elementVan: (id: number) => number | undefined, zones: readonly Zone[],
): Set<number> {
  const per = new Map<number, OnderdeelPlek[]>();
  for (const p of plekken) {
    const k = elementVan(p.id) ?? -p.id;
    per.set(k, [...(per.get(k) ?? []), p]);
  }
  const uit = new Set<number>();
  for (const groep of per.values()) {
    const x = groep.reduce((s, p) => s + p.m.x, 0) / groep.length;
    const y = groep.reduce((s, p) => s + p.m.y, 0) / groep.length;
    if (zones.some((z) => x >= z.x0 && x <= z.x1 && y >= z.y0 && y <= z.y1)) for (const p of groep) uit.add(p.id);
  }
  return uit;
}

export interface LabelGroep {
  /** Prefix per line, e.g. 'SR1'. */
  label: string;
  plekken: readonly OnderdeelPlek[];
  waarden: ReadonlyMap<number, string>;
}

/**
 * Stacked parts in one label: the parts of the first group carry the tag,
 * each part of a later group joins the nearest one in plan (within `afstand`
 * mm, one per group) as an extra line "label: value". A part with no partner
 * keeps a tag of its own. Result: part id -> tag text ('\n' between lines).
 */
export function voegSamen(groepen: readonly LabelGroep[], afstand = 150): Map<number, string> {
  const [eerste, ...rest] = groepen;
  const uit = new Map<number, string>();
  if (!eerste) return uit;
  const dragers = eerste.plekken.filter((p) => eerste.waarden.has(p.id));
  for (const p of dragers) uit.set(p.id, `${eerste.label}: ${eerste.waarden.get(p.id)}`);
  for (const g of rest) {
    const bezet = new Set<number>();
    for (const p of g.plekken) {
      const waarde = g.waarden.get(p.id);
      if (waarde === undefined) continue;
      let beste: OnderdeelPlek | null = null;
      let d = afstand;
      for (const q of dragers) {
        const dq = Math.hypot(q.m.x - p.m.x, q.m.y - p.m.y);
        if (dq <= d && !bezet.has(q.id)) { d = dq; beste = q; }
      }
      const regel = `${g.label}: ${waarde}`;
      if (beste) { bezet.add(beste.id); uit.set(beste.id, `${uit.get(beste.id)}\n${regel}`); }
      else uit.set(p.id, regel);
    }
  }
  return uit;
}

/**
 * Part -> tag map with one tag per part: the part's own value, filtered by
 * the name of the element it belongs to. Parts without a value get no tag.
 */
export function tagPerOnderdeel(
  onderdelen: ReadonlyMap<number, TagElement>, waarden: ReadonlyMap<number, string>,
): Map<number, TagElement> {
  const uit = new Map<number, TagElement>();
  for (const [id, waarde] of waarden) {
    const element = onderdelen.get(id);
    if (element) uit.set(id, { elementId: id, naam: element.naam, tekst: waarde, vlak: false });
  }
  return uit;
}
