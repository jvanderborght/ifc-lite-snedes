/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Element tags on a laid-out sheet, like the labels in an hsbCAD plan: per
 * element that a section cuts, its text in a white box with a red frame.
 *
 * - Only elements drawn in that drawing get a tag (cut, or with a view depth
 *   also seen beyond the cut), and only those whose name matches the
 *   section's filter (no filter: no tags).
 * - Position: the centre of the element's cut lines, measured along and
 *   across their main direction.
 * - Walls: the text runs along the wall, never upside down. Floors and roofs:
 *   always horizontal.
 * Sizes are model mm, like the other annotations.
 */

import type { GeplaatsteTekening } from '../blad.js';
import type { Punt } from '../dxf/r2000.js';
import type { Annotatie } from '../markering.js';
import type { TagElement } from './elementen.js';

export interface TagOpties {
  /** Part id -> element (see `tagElementen`). */
  onderdelen: ReadonlyMap<number, TagElement>;
  /**
   * Per section name: regular expression on the element name. Sections
   * without an entry get no tags.
   */
  perSnede: Readonly<Record<string, string>>;
  /**
   * Per section name: a different part -> tag map for that section, e.g. one
   * tag per part with its position number instead of one per element.
   */
  onderdelenPerSnede?: Readonly<Record<string, ReadonlyMap<number, TagElement>>>;
  /** Text height in mm. Default 150 (hsbCAD's default label size). */
  teksthoogte?: number;
  /** Width factor the text is written with (DxfOpties.tekstbreedte), to size the boxes. Default 1. */
  breedtefactor?: number;
}

export const STANDAARD_TAGHOOGTE = 150;

/** Arial advance widths in em for the characters tags use most; others get `ANDERE`. */
const ARIAL_EM: Readonly<Record<string, number>> = {
  ' ': 0.278, '.': 0.278, ',': 0.278, ':': 0.278, ';': 0.278, '/': 0.278, '|': 0.26, '!': 0.278, "'": 0.191,
  '-': 0.333, '_': 0.556, '(': 0.333, ')': 0.333, I: 0.278, J: 0.5, M: 0.833, W: 0.944, i: 0.222, l: 0.222,
  m: 0.833, w: 0.722, f: 0.278, t: 0.278, r: 0.333, j: 0.222,
};
const ANDERE = { cijfer: 0.556, hoofdletter: 0.667, kleine: 0.556 };
/** Arial cap height in em: a DXF TEXT height is the cap height, not the em size. */
const ARIAL_KAPHOOGTE = 0.716;

/**
 * Approximate width of Arial text for a given DXF text height. No font
 * metrics are available here; the box only needs to fit around the text.
 */
export function tekstbreedte(tekst: string, hoogte: number): number {
  let em = 0;
  for (const c of tekst) {
    em += ARIAL_EM[c] ?? (/[0-9]/.test(c) ? ANDERE.cijfer : /[A-Z]/.test(c) ? ANDERE.hoofdletter : ANDERE.kleine);
  }
  return (em / ARIAL_KAPHOOGTE) * hoogte;
}

/** Main direction of a set of segments in degrees, folded to (-90, 90]. */
export function hoofdrichting(segmenten: ReadonlyArray<{ a: Punt; b: Punt }>): number {
  let c = 0;
  let s = 0;
  for (const { a, b } of segmenten) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    if (l2 === 0) continue;
    // Doubled angle, weighted by length: opposite directions add up instead of cancelling.
    c += (dx * dx - dy * dy) / Math.sqrt(l2);
    s += (2 * dx * dy) / Math.sqrt(l2);
  }
  let graden = (Math.atan2(s, c) / 2) * (180 / Math.PI);
  if (graden <= -90 + 1e-9) graden += 180;
  if (graden > 90) graden -= 180;
  return graden;
}

/** Centre of the segments, measured along and across direction `graden`. */
function midden(segmenten: ReadonlyArray<{ a: Punt; b: Punt }>, graden: number): Punt {
  const r = (graden * Math.PI) / 180;
  const u = { x: Math.cos(r), y: Math.sin(r) };
  const w = { x: -u.y, y: u.x };
  let u0 = Infinity, u1 = -Infinity, w0 = Infinity, w1 = -Infinity;
  for (const { a, b } of segmenten) {
    for (const p of [a, b]) {
      const pu = p.x * u.x + p.y * u.y;
      const pw = p.x * w.x + p.y * w.y;
      u0 = Math.min(u0, pu); u1 = Math.max(u1, pu);
      w0 = Math.min(w0, pw); w1 = Math.max(w1, pw);
    }
  }
  const mu = (u0 + u1) / 2;
  const mw = (w0 + w1) / 2;
  return { x: u.x * mu + w.x * mw, y: u.y * mu + w.y * mw };
}

/** Line spacing of multi-line tags ('\n' in the text), in text heights. */
const REGELAFSTAND = 1.6;

/** Frame corners of a tag centred on `p`, counter-clockwise. A '\n' starts a new line. */
export function tagKader(tekst: string, p: Punt, graden: number, hoogte: number, breedtefactor = 1): Punt[] {
  const regels = tekst.split('\n');
  const marge = 0.35 * hoogte;
  const hb = Math.max(...regels.map((r) => tekstbreedte(r, hoogte) * breedtefactor)) / 2 + marge;
  const hh = (hoogte + (regels.length - 1) * REGELAFSTAND * hoogte) / 2 + marge;
  const r = (graden * Math.PI) / 180;
  const u = { x: Math.cos(r), y: Math.sin(r) };
  const w = { x: -u.y, y: u.x };
  const hoek = (su: number, sw: number): Punt => ({
    x: p.x + u.x * su * hb + w.x * sw * hh, y: p.y + u.y * su * hb + w.y * sw * hh,
  });
  return [hoek(-1, -1), hoek(1, -1), hoek(1, 1), hoek(-1, 1)];
}

/** Do two convex polygons overlap (separating axis test)? Touching counts as apart. */
export function overlappen(a: Punt[], b: Punt[]): boolean {
  for (const veelhoek of [a, b]) {
    for (let i = 0; i < veelhoek.length; i++) {
      const p = veelhoek[i];
      const q = veelhoek[(i + 1) % veelhoek.length];
      const n = { x: p.y - q.y, y: q.x - p.x };
      const proj = (v: Punt[]): [number, number] => {
        let lo = Infinity, hi = -Infinity;
        for (const c of v) { const d = c.x * n.x + c.y * n.y; lo = Math.min(lo, d); hi = Math.max(hi, d); }
        return [lo, hi];
      };
      const [a0, a1] = proj(a);
      const [b0, b1] = proj(b);
      if (a1 <= b0 + 1e-6 || b1 <= a0 + 1e-6) return false;
    }
  }
  return true;
}

/** Inside the closed outlines (even-odd rule over all segments, ray towards +X)? */
function binnen(p: Punt, segmenten: ReadonlyArray<{ a: Punt; b: Punt }>): boolean {
  let in_ = false;
  for (const { a, b } of segmenten) {
    if ((a.y > p.y) === (b.y > p.y)) continue;
    const x = a.x + ((p.y - a.y) / (b.y - a.y)) * (b.x - a.x);
    if (x > p.x) in_ = !in_;
  }
  return in_;
}

/**
 * The centre of a ring (an edge strip around a floor) or of scattered parts
 * (anchors) can lie outside the element, far from it. Outside every cut
 * outline and farther than `max` from every segment: the nearest point on
 * the segments instead.
 */
export function opElement(p: Punt, segmenten: ReadonlyArray<{ a: Punt; b: Punt }>, max: number): Punt {
  if (binnen(p, segmenten)) return p;
  let beste = p;
  let afstand = Infinity;
  for (const { a, b } of segmenten) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2));
    const q = { x: a.x + t * dx, y: a.y + t * dy };
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < afstand) { afstand = d; beste = q; }
  }
  return afstand > max ? beste : p;
}

/** One tag: white box, red frame, text; in that order so the text ends on top. */
export function tagAnnotatie(tekst: string, p: Punt, graden: number, hoogte: number, breedtefactor = 1): Annotatie[] {
  const kader = tagKader(tekst, p, graden, hoogte, breedtefactor);
  const regels = tekst.split('\n');
  // Lines stacked across the text direction, the block centred on p, first line on top.
  const r = (graden * Math.PI) / 180;
  const w = { x: -Math.sin(r), y: Math.cos(r) };
  const teksten: Annotatie[] = regels.map((waarde, i) => {
    const s = ((regels.length - 1) / 2 - i) * REGELAFSTAND * hoogte;
    return { soort: 'tekst', laag: 'tag', p: { x: p.x + w.x * s, y: p.y + w.y * s }, hoogte, waarde, rotatie: graden };
  });
  return [
    { soort: 'vlak', laag: 'tagvlak', punten: kader },
    { soort: 'veelhoek', laag: 'tagkader', punten: kader },
    ...teksten,
  ];
}

/** Tags for every drawing on the sheet. */
export function tagAnnotaties(geplaatst: GeplaatsteTekening[], opties: TagOpties): Annotatie[] {
  const h = opties.teksthoogte ?? STANDAARD_TAGHOOGTE;
  const bf = opties.breedtefactor ?? 1;
  const uit: Annotatie[] = [];
  for (const t of geplaatst) {
    const patroon = opties.perSnede[t.vlak.naam];
    if (patroon === undefined) continue;
    const filter = new RegExp(patroon);
    const onderdelen = opties.onderdelenPerSnede?.[t.vlak.naam] ?? opties.onderdelen;
    // Cut lines place the tag; an element seen only beyond the cut uses its visible lines.
    const perElement = new Map<number, { element: TagElement; snede: { a: Punt; b: Punt }[]; zicht: { a: Punt; b: Punt }[] }>();
    for (const l of t.lijnen) {
      if (l.soort === 'verborgen') continue;
      const element = onderdelen.get(l.entityId);
      if (!element || !element.tekst || !filter.test(element.naam)) continue;
      const e = perElement.get(element.elementId) ?? { element, snede: [], zicht: [] };
      e[l.soort].push(l);
      perElement.set(element.elementId, e);
    }
    const d = t.verschuiving;
    const geplaatsteKaders: Punt[][] = [];
    const volgorde = [...perElement.values()].sort((a, b) => a.element.naam.localeCompare(b.element.naam, undefined, { numeric: true }));
    for (const { element, snede, zicht } of volgorde) {
      const segmenten = snede.length ? snede : zicht;
      const graden = element.vlak ? 0 : hoofdrichting(segmenten);
      const m = opElement(midden(segmenten, graden), segmenten, 3 * h);
      const p0 = { x: m.x + d.x, y: m.y + d.y };
      // Overlaps an earlier tag (parallel walls side by side): slide along the
      // element by one tag length at a time, alternating sides; a floor or roof
      // tag may also move up or down by one tag height. Else keep the centre.
      const r = (graden * Math.PI) / 180;
      const u = { x: Math.cos(r), y: Math.sin(r) };
      const w = { x: -u.y, y: u.x };
      const regels = element.tekst.split('\n');
      const stap = Math.max(...regels.map((x) => tekstbreedte(x, h) * bf)) + 1.2 * h;
      const stapW = (1 + (regels.length - 1) * 1.6) * h + 1.2 * h;
      const pogingen: [number, number][] = element.vlak
        ? [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [0, 2], [0, -2], [2, 0], [-2, 0]]
        : [[0, 0], [1, 0], [-1, 0], [2, 0], [-2, 0]];
      let p = p0;
      for (const [ku, kw] of pogingen) {
        const kandidaat = { x: p0.x + u.x * ku * stap + w.x * kw * stapW, y: p0.y + u.y * ku * stap + w.y * kw * stapW };
        if (!geplaatsteKaders.some((g) => overlappen(g, tagKader(element.tekst, kandidaat, graden, h, bf)))) { p = kandidaat; break; }
      }
      geplaatsteKaders.push(tagKader(element.tekst, p, graden, h, bf));
      uit.push(...tagAnnotatie(element.tekst, p, graden, h, bf));
    }
  }
  return uit;
}
