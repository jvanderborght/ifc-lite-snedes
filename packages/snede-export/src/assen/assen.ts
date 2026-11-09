/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Grid axes (IfcGrid / IfcGridAxis) on plan sections.
 *
 * hsbCAD writes one small grid per dwelling and level (axes Y1, Y2, X1, X2),
 * without an object placement, its points in world coordinates. A plan at
 * height h gets, per grid footprint, the grid of the highest level at or
 * below h (the lowest when none is below), and only footprints with drawn
 * geometry inside: grids parked far beside the building stay out.
 * Each axis is drawn extended past its ends, with its tag in a circle at both
 * ends. Sizes are model mm.
 */

import type { GeplaatsteTekening } from '../blad.js';
import type { Punt } from '../dxf/r2000.js';
import type { Annotatie } from '../markering.js';
import { tekenassen, type Vec3 } from '../vlak.js';

/** The slice of an `IfcDataStore` this module reads. */
export interface AsStore {
  entityIndex: { byType: { get(key: string): number[] | undefined } };
  getEntity?(id: number): { type?: string; attributes: ReadonlyArray<unknown> } | null;
  /** Model length unit in metres (0.001 for millimetres). */
  lengthUnitScale?: number;
}

export interface AsLijn {
  rasterId: number;
  tag: string;
  a: Vec3;
  b: Vec3;
}

export interface AsOpties {
  lijnen: readonly AsLijn[];
  /** Extension past each axis end in mm. Default 1000. */
  overstek?: number;
  /** Radius of the tag circle in mm. Default 300. */
  straal?: number;
  /** Tag text height in mm. Default 250. */
  teksthoogte?: number;
}

/** A grid is drawn when at least this many drawn (cut or visible) line pieces lie within its footprint (+ MARGE mm). */
const MIN_LIJNEN = 10;
const MARGE = 500;

const ids = (v: unknown): number[] => (Array.isArray(v) ? v.filter((x): x is number => typeof x === 'number') : []);

/**
 * Every grid axis that is a straight polyline. Grids with an object
 * placement are skipped (not seen in hsbCAD exports; would need the
 * placement chain): the count of skipped grids is returned.
 */
export function leesAssen(store: AsStore): { lijnen: AsLijn[]; overgeslagen: number } {
  const mm = (store.lengthUnitScale ?? 0.001) * 1000;
  const lijnen: AsLijn[] = [];
  let overgeslagen = 0;
  const ent = (id: number) => store.getEntity?.(id) ?? null;
  for (const rasterId of store.entityIndex.byType.get('IFCGRID') ?? []) {
    const raster = ent(rasterId);
    if (!raster) continue;
    if (raster.attributes[5] !== null && raster.attributes[5] !== undefined) { overgeslagen++; continue; }
    for (const asId of [...ids(raster.attributes[7]), ...ids(raster.attributes[8]), ...ids(raster.attributes[9])]) {
      const as = ent(asId);
      const curve = typeof as?.attributes[1] === 'number' ? ent(as.attributes[1]) : null;
      if (!as || !curve || String(curve.type).toUpperCase() !== 'IFCPOLYLINE') continue;
      const punten = ids(curve.attributes[0]).map((id) => ent(id)?.attributes[0])
        .filter((c): c is number[] => Array.isArray(c) && c.length >= 2);
      if (punten.length < 2) continue;
      const v = (c: number[]): Vec3 => ({ x: c[0] * mm, y: c[1] * mm, z: (c[2] ?? 0) * mm });
      lijnen.push({ rasterId, tag: String(as.attributes[0] ?? ''), a: v(punten[0]), b: v(punten[punten.length - 1]) });
    }
  }
  return { lijnen, overgeslagen };
}

const sleutel = (l: readonly AsLijn[]): string =>
  l.map((x) => [x.a.x, x.a.y, x.b.x, x.b.y].map((n) => Math.round(n / 10)).join(',')).sort().join('|');

/** Axes of the grids a plan at height `h` shows (see the module comment). */
export function assenVoorHoogte(lijnen: readonly AsLijn[], h: number): AsLijn[] {
  const perRaster = new Map<number, AsLijn[]>();
  for (const l of lijnen) perRaster.set(l.rasterId, [...(perRaster.get(l.rasterId) ?? []), l]);
  const perVoetafdruk = new Map<string, { z: number; lijnen: AsLijn[] }[]>();
  for (const r of perRaster.values()) {
    const k = sleutel(r);
    perVoetafdruk.set(k, [...(perVoetafdruk.get(k) ?? []), { z: Math.min(...r.map((l) => Math.min(l.a.z, l.b.z))), lijnen: r }]);
  }
  const uit: AsLijn[] = [];
  for (const niveaus of perVoetafdruk.values()) {
    const onder = niveaus.filter((n) => n.z <= h).sort((p, q) => q.z - p.z);
    uit.push(...(onder[0] ?? [...niveaus].sort((p, q) => p.z - q.z)[0]).lijnen);
  }
  return uit;
}

/** Axis lines and tag circles for every plan on the sheet. */
export function asAnnotaties(geplaatst: GeplaatsteTekening[], opties: AsOpties): Annotatie[] {
  const overstek = opties.overstek ?? 1000;
  const r = opties.straal ?? 300;
  const h = opties.teksthoogte ?? 250;
  const uit: Annotatie[] = [];
  for (const t of geplaatst) {
    if (!t.isPlan || !t.kader) continue;
    const { u, v } = tekenassen(t.vlak);
    const d = t.verschuiving;
    const naar2d = (p: Vec3): Punt => ({ x: p.x * u.x + p.y * u.y + p.z * u.z + d.x, y: p.x * v.x + p.y * v.y + p.z * v.z + d.y });
    const gekozen = assenVoorHoogte(opties.lijnen, t.vlak.oorsprong.z);
    const perRaster = new Map<number, { a: Punt; b: Punt; tag: string }[]>();
    for (const l of gekozen) perRaster.set(l.rasterId, [...(perRaster.get(l.rasterId) ?? []), { a: naar2d(l.a), b: naar2d(l.b), tag: l.tag }]);
    // Only grids with cut geometry inside their footprint: the drawing's extents are no test,
    // one stray part far away stretches them over the grids parked beside the building.
    const midden = t.lijnen.filter((l) => l.soort !== 'verborgen')
      .map((l) => ({ x: (l.a.x + l.b.x) / 2 + d.x, y: (l.a.y + l.b.y) / 2 + d.y }));
    const gezien = new Set<string>();
    for (const assen of perRaster.values()) {
      const xs = assen.flatMap((s) => [s.a.x, s.b.x]);
      const ys = assen.flatMap((s) => [s.a.y, s.b.y]);
      const [x0, x1, y0, y1] = [Math.min(...xs) - MARGE, Math.max(...xs) + MARGE, Math.min(...ys) - MARGE, Math.max(...ys) + MARGE];
      let binnen = 0;
      for (const p of midden) if (p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1 && ++binnen >= MIN_LIJNEN) break;
      if (binnen < MIN_LIJNEN) continue;
      for (const { a, b, tag } of assen) {
        const lengte = Math.hypot(b.x - a.x, b.y - a.y);
        if (lengte === 0) continue;
        const sl = [a.x, a.y, b.x, b.y].map((n) => Math.round(n)).join(',');
        if (gezien.has(sl)) continue;
        gezien.add(sl);
        const e = { x: (b.x - a.x) / lengte, y: (b.y - a.y) / lengte };
        const p0 = { x: a.x - e.x * overstek, y: a.y - e.y * overstek };
        const p1 = { x: b.x + e.x * overstek, y: b.y + e.y * overstek };
        uit.push({ soort: 'lijn', laag: 'as', a: p0, b: p1 });
        for (const [p, s] of [[p0, -1], [p1, 1]] as const) {
          const m = { x: p.x + e.x * s * r, y: p.y + e.y * s * r };
          uit.push({ soort: 'cirkel', laag: 'aslabel', m, straal: r });
          if (tag) uit.push({ soort: 'tekst', laag: 'aslabel', p: m, hoogte: h, waarde: tag });
        }
      }
    }
  }
  return uit;
}
