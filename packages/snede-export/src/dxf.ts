/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * DXF output: layers per IFC class (SNEDE_<class> for cut lines, ZICHT_<class>
 * for visible lines beyond the cut, VERBORGEN_<class> for hidden lines), ACI
 * colour per class, lineweight per line kind, lines chained into polylines.
 */

import { DxfR2000, type Eenheid, type Lijndikte, type Lijntype, type Punt } from './dxf/r2000.js';
import type { Lijn, LijnSoort } from './genereer.js';
import type { Annotatie, AnnotatieLaag } from './markering.js';
import { maakPolylijnen } from './polylijnen.js';

/** Default ACI colour per IFC class; unknown classes get 7 (white/black). */
export const STANDAARD_KLEUREN: Readonly<Record<string, number>> = {
  IfcWall: 1, IfcWallStandardCase: 1, IfcCurtainWall: 4, IfcSlab: 3,
  IfcRoof: 3, IfcBeam: 6, IfcColumn: 6, IfcMember: 4, IfcPlate: 5,
  IfcWindow: 140, IfcDoor: 30, IfcStair: 2, IfcStairFlight: 2, IfcRailing: 8,
  IfcCovering: 9, IfcFooting: 3, IfcBuildingElementProxy: 8,
  IfcFurnishingElement: 252,
};

interface LaagStijl { voorvoegsel: string; lijndikte: Lijndikte; lijntype: Lijntype }

/** Default layer style per line kind (prefix, lineweight, linetype). */
export const STANDAARD_LAAGSTIJL: Readonly<Record<LijnSoort, LaagStijl>> = {
  snede: { voorvoegsel: 'SNEDE', lijndikte: 50, lijntype: 'Continuous' },
  zicht: { voorvoegsel: 'ZICHT', lijndikte: 18, lijntype: 'Continuous' },
  verborgen: { voorvoegsel: 'VERBORGEN', lijndikte: 13, lijntype: 'DASHED' },
};

export interface DxfOpties {
  kleuren?: Readonly<Record<string, number>>;
  /** Include hidden lines (dashed layer). Default false. */
  verborgenLijnen?: boolean;
  /** Output unit; input lines are always mm. Default 'mm'. */
  eenheid?: Eenheid;
  /** Section markers and titles (mm, sheet coordinates). */
  annotaties?: Annotatie[];
  /** Dash and gap of hidden lines in model mm. Default 50 / 25 (1 / 0.5 mm on paper at 1:50). */
  streeppatroon?: { streep: number; gat: number };
  /**
   * Hatch the cut faces: per element one HATCH over its closed cut outlines
   * on layer ARCERING_<class>, associative to those outline polylines (the
   * hatch follows when a boundary is edited in AutoCAD/BricsCAD). `ansi31` scale is in model mm per pattern
   * unit (default 20: lines 63.5 mm apart). Default: no hatching.
   */
  arcering?: { soort: 'ansi31'; schaal?: number } | { soort: 'vol' };
  /**
   * Black and white: every coloured layer gets ACI 7 (black on white, white
   * on black); grey and white layers (8, 9, 250-255) keep theirs, so a tag's
   * white box stays white under its dark text. Default false.
   */
  zwartWit?: boolean;
  /**
   * Width factor of every text (e.g. 0.7 to match a narrow company text
   * style). Default 1. Tag boxes must be sized with the same
   * factor (TagOpties.breedtefactor).
   */
  tekstbreedte?: number;
}

/** In black and white, keep achromatic colours (greys and white) and turn the rest into ACI 7. */
const zw = (aci: number): number => (aci === 8 || aci === 9 || aci >= 250 ? aci : 7);

export const STANDAARD_STREEPPATROON = { streep: 50, gat: 25 } as const;

/** Layers for annotations: name, ACI colour, lineweight, optional linetype. */
export const ANNOTATIELAGEN: Readonly<Record<AnnotatieLaag, { naam: string; aci: number; lijndikte: Lijndikte; lijntype?: Lijntype }>> = {
  markering: { naam: 'SNEDEMARKERING', aci: 7, lijndikte: 35 },
  titel: { naam: 'SNEDETITEL', aci: 7, lijndikte: 25 },
  // Element tags: red frame, white box (ACI 255 is true white, not inverted like 7). The text
  // is ACI 250 (51,51,51), the darkest ACI: 7 would show white on a dark screen, invisible on the box.
  tag: { naam: 'WANDTAG', aci: 250, lijndikte: 25 },
  tagkader: { naam: 'WANDTAG_KADER', aci: 1, lijndikte: 25 },
  tagvlak: { naam: 'WANDTAG_VLAK', aci: 255, lijndikte: 0 },
  // Grid axes: dashed grey lines, tags in a circle.
  as: { naam: 'ASSEN', aci: 8, lijndikte: 18, lijntype: 'DASHED' },
  aslabel: { naam: 'ASLABEL', aci: 250, lijndikte: 25 },
};

/** Millimetres per drawing unit. */
export const MM_PER: Readonly<Record<Eenheid, number>> = { mm: 1, cm: 10, m: 1000 };

const BEKENDE_KLASSEN = new Map(Object.keys(STANDAARD_KLEUREN).map((k) => [k.toUpperCase(), k]));

/**
 * IFC type names are stored uppercase in STEP; render them as IfcPascalCase.
 * Word boundaries are unknown for uppercase input, so known classes come
 * from the colour table and the rest becomes 'Ifc' + lowercase.
 */
export function klasseNaam(ifcType: string): string {
  const bekend = BEKENDE_KLASSEN.get(ifcType.toUpperCase());
  if (bekend) return bekend;
  if (/^Ifc[A-Z]/.test(ifcType)) return ifcType;
  const kleine = ifcType.toLowerCase();
  return kleine.startsWith('ifc') ? `Ifc${kleine.slice(3)}` : ifcType;
}

/** Write lines (already in drawing millimetres) to a DXF string. */
export function schrijfDxf(lijnen: Lijn[], opties: DxfOpties = {}): string {
  const tabel = opties.kleuren ?? STANDAARD_KLEUREN;
  const kleur = (klasse: string): number => (opties.zwartWit ? zw(tabel[klasse] ?? 7) : tabel[klasse] ?? 7);
  const eenheid = opties.eenheid ?? 'mm';
  const f = 1 / MM_PER[eenheid];
  const schaal = (p: Punt): Punt => ({ x: p.x * f, y: p.y * f });
  const patroon = opties.streeppatroon ?? STANDAARD_STREEPPATROON;
  const dxf = new DxfR2000(eenheid, { streep: patroon.streep * f, gat: patroon.gat * f });
  const gekozen = lijnen.filter((l) => l.soort !== 'verborgen' || opties.verborgenLijnen);
  // Chaining tolerances are in mm, so scale only when writing.
  const polylijnen = maakPolylijnen(gekozen).map((p) => ({ ...p, punten: p.punten.map(schaal) }));
  // Hatching: per element one associative HATCH whose loops are its closed
  // cut polylines (at least 3 vertices); those polylines point back to it.
  const perElement = new Map<number, { klasse: string; handle: string; lussen: Punt[][]; bronnen: string[] }>();
  if (opties.arcering) {
    for (const p of polylijnen) {
      if (p.soort !== 'snede' || !p.gesloten || p.punten.length < 3 || perElement.has(p.entityId)) continue;
      perElement.set(p.entityId, { klasse: klasseNaam(p.ifcType), handle: dxf.reserveer(), lussen: [], bronnen: [] });
    }
  }
  for (const p of polylijnen) {
    const klasse = klasseNaam(p.ifcType);
    const stijl = STANDAARD_LAAGSTIJL[p.soort];
    const laag = dxf.laag(`${stijl.voorvoegsel}_${klasse}`, kleur(klasse), stijl.lijndikte, stijl.lijntype);
    const e = p.soort === 'snede' && p.gesloten && p.punten.length >= 3 ? perElement.get(p.entityId) : undefined;
    if (p.punten.length === 2 && !p.gesloten) dxf.lijn(p.punten[0], p.punten[1], laag);
    else {
      const handle = dxf.polylijn(p.punten, p.gesloten, laag, undefined, e?.handle);
      if (e && handle) { e.lussen.push(p.punten); e.bronnen.push(handle); }
    }
  }
  if (opties.arcering) {
    const patroon = opties.arcering.soort === 'vol'
      ? { soort: 'vol' as const }
      : { soort: 'ansi31' as const, schaal: (opties.arcering.schaal ?? 20) * f };
    for (const { klasse, handle, lussen, bronnen } of perElement.values()) {
      dxf.arcering(lussen, dxf.laag(`ARCERING_${klasse}`, kleur(klasse), 9), patroon, { handle, bronnen });
    }
  }
  for (const a of opties.annotaties ?? []) {
    const stijl = ANNOTATIELAGEN[a.laag];
    const laag = dxf.laag(stijl.naam, opties.zwartWit ? zw(stijl.aci) : stijl.aci, stijl.lijndikte, stijl.lijntype);
    if (a.soort === 'lijn') dxf.lijn(schaal(a.a), schaal(a.b), laag);
    else if (a.soort === 'veelhoek') dxf.polylijn(a.punten.map(schaal), true, laag);
    else if (a.soort === 'vlak') dxf.arcering([a.punten.map(schaal)], laag, { soort: 'vol' });
    else if (a.soort === 'cirkel') {
      // Closed two-vertex polyline with bulge 1 on both halves: a full circle.
      const m = schaal(a.m);
      const r = a.straal * f;
      dxf.polylijn([{ x: m.x - r, y: m.y }, { x: m.x + r, y: m.y }], true, laag, [1, 1]);
    }
    else dxf.tekst(schaal(a.p), a.hoogte * f, a.waarde, laag, { horizontaal: 1, verticaal: 2, rotatieGraden: a.rotatie, breedte: opties.tekstbreedte });
  }
  return dxf.toString();
}
