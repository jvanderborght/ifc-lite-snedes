/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';
import { RelationshipType } from '@ifc-lite/data';
import { legBladAan } from '../blad.js';
import { schrijfDxf } from '../dxf.js';
import type { Lijn } from '../genereer.js';
import { vlakUitTekst } from '../vlak.js';
import { tagElementen, type TagElement, type TagStore } from './elementen.js';
import { hoofdrichting, tagAnnotatie, tagAnnotaties, tagKader, tekstbreedte } from './plaatsing.js';
import { STANDAARD_SJABLOON, vulSjabloon } from './sjabloon.js';

describe('vulSjabloon', () => {
  const velden: Record<string, string> = { Name: '00E02', 'Additional information.Information': '02', Description: '11' };
  const lees = (v: string): string => velden[v] ?? '';

  it('fills fields and keeps an optional part when it has a value', () => {
    expect(vulSjabloon(STANDAARD_SJABLOON, lees)).toBe('00E02 / MV: 02');
  });
  it('falls back to the next field after |', () => {
    expect(vulSjabloon('@(Name) / @(Leeg.Veld|Description)', lees)).toBe('00E02 / 11');
  });
  it('drops an optional part when a field inside is empty', () => {
    expect(vulSjabloon('@(Name)[ / MV: @(Leeg.Veld)]', lees)).toBe('00E02');
  });
});

describe('hoofdrichting', () => {
  it('follows the long sides of a rectangle, folded to (-90, 90]', () => {
    const r = (x0: number, y0: number, x1: number, y1: number) => {
      const h = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
      return h.map((a, i) => ({ a, b: h[(i + 1) % 4] }));
    };
    expect(hoofdrichting(r(0, 0, 5000, 300))).toBeCloseTo(0);
    expect(hoofdrichting(r(0, 0, 300, 5000))).toBeCloseTo(90);
    expect(hoofdrichting([{ a: { x: 1000, y: 1000 }, b: { x: 0, y: 0 } }])).toBeCloseTo(45);
    expect(hoofdrichting([{ a: { x: 0, y: 1000 }, b: { x: 1000, y: 0 } }])).toBeCloseTo(-45);
  });
});

// Wall 1 (parts 11, 12) and slab 2 (part 21); an unnamed wall 3.
function store(): TagStore {
  const naam: Record<number, string> = { 1: '00E02', 2: '01F12', 3: '', 11: 'stijl', 12: 'plaat', 21: 'balk' };
  const type: Record<number, string> = { 1: 'IfcWall', 2: 'IfcSlab', 3: 'IfcWall', 11: 'IfcBeam', 12: 'IfcPlate', 21: 'IfcBeam' };
  const kinderen: Record<number, number[]> = { 1: [11, 12], 2: [21] };
  return {
    entities: {
      getName: (id) => naam[id] ?? '',
      getDescription: () => '',          // like the columnar parser: only the raw entity has it
      getTypeName: (id) => type[id] ?? '',
    },
    entityIndex: { byType: { get: (k) => ({ IFCWALL: [1, 3], IFCSLAB: [2] } as Record<string, number[]>)[k] } },
    relationships: {
      getRelated: (id, rel, richting) => (rel === RelationshipType.Aggregates && richting === 'forward' ? kinderen[id] ?? [] : []),
    },
    getEntity: (id) => (id === 2 ? { attributes: ['guid', null, '01F12', '12'] } : null),
    getProperties: (id) => (id === 1
      ? [{ name: 'Additional information', properties: [{ name: 'Information', value: '02' }] }]
      : []),
  };
}

describe('tagElementen', () => {
  const m = tagElementen(store());
  it('maps every part to its element with the filled template', () => {
    expect(m.get(11)).toMatchObject({ elementId: 1, tekst: '00E02 / MV: 02', vlak: false });
    expect(m.get(12)?.elementId).toBe(1);
    expect(m.get(21)).toMatchObject({ elementId: 2, tekst: '01F12 / MV: 12', vlak: true });
  });
  it('skips elements without a name', () => {
    expect(m.has(3)).toBe(false);
  });
});

describe('tagAnnotaties', () => {
  const wand: TagElement = { elementId: 1, naam: '00E02', tekst: '00E02 / MV: 02', vlak: false };
  const vloer: TagElement = { elementId: 2, naam: '01F12', tekst: '01F12 / MV: 12', vlak: true };
  const onderdelen = new Map([[11, wand], [21, vloer]]);
  // A vertical wall (x 0..300, y 0..6000) and a floor piece; plan at z = 1000.
  const rand = (id: number, x0: number, y0: number, x1: number, y1: number): Lijn[] => {
    const h = [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    return h.map((a, i) => ({ soort: 'snede', ifcType: 'IfcBeam', entityId: id, a, b: h[(i + 1) % 4] }));
  };
  const [g] = legBladAan([{ vlak: vlakUitTekst('P:z=1000'), lijnen: [...rand(11, 0, 0, 300, 6000), ...rand(21, 1000, 0, 4000, 2000)] }],
    { plannen: 'wereld' });

  it('tags only elements whose name matches the section filter', () => {
    const a = tagAnnotaties([g], { onderdelen, perSnede: { P: '^00' } });
    const teksten = a.filter((x) => x.soort === 'tekst');
    expect(teksten).toHaveLength(1);
    expect(teksten[0]).toMatchObject({ waarde: '00E02 / MV: 02', rotatie: 90, p: { x: 150, y: 3000 } });
  });
  it('keeps floor tags horizontal, and gives none without a filter', () => {
    const a = tagAnnotaties([g], { onderdelen, perSnede: { P: '^01F' } });
    expect(a.find((x) => x.soort === 'tekst')).toMatchObject({ rotatie: 0, p: { x: 2500, y: 1000 } });
    expect(tagAnnotaties([g], { onderdelen, perSnede: {} })).toHaveLength(0);
  });
  it('slides a tag along the wall when it would cover the tag of a parallel wall', () => {
    const buur: TagElement = { elementId: 3, naam: '00P31', tekst: '00P31 / MV: 01', vlak: false };
    const [g2] = legBladAan([{ vlak: vlakUitTekst('P:z=1000'), lijnen: [...rand(11, 0, 0, 300, 6000), ...rand(31, 300, 0, 500, 6000)] }],
      { plannen: 'wereld' });
    const a = tagAnnotaties([g2], { onderdelen: new Map([[11, wand], [31, buur]]), perSnede: { P: '^00' } });
    const [t1, t2] = a.filter((x) => x.soort === 'tekst') as { p: { x: number; y: number } }[];
    expect(t1.p.y).toBeCloseTo(3000);
    expect(Math.abs(t2.p.y - 3000)).toBeGreaterThan(1500);
    expect(tekstbreedte('00E02 / MV: 02', 150)).toBeGreaterThan(1300);
  });
  it('tags an element seen only beyond the cut on its visible lines', () => {
    const dak: TagElement = { elementId: 4, naam: '01R23', tekst: '01R23 / MV: 23', vlak: true };
    const zicht = rand(41, 0, 0, 2000, 1000).map((l) => ({ ...l, soort: 'zicht' as const }));
    const [g3] = legBladAan([{ vlak: vlakUitTekst('P:z=6000', 700), lijnen: zicht }], { plannen: 'wereld' });
    const a = tagAnnotaties([g3], { onderdelen: new Map([[41, dak]]), perSnede: { P: '^01R' } });
    expect(a.find((x) => x.soort === 'tekst')).toMatchObject({ waarde: '01R23 / MV: 23', p: { x: 1000, y: 500 } });
  });
  it('moves the tag of a ring-shaped element from its empty centre onto the element', () => {
    const rand1: TagElement = { elementId: 5, naam: 'DR26', tekst: 'DR26 / MV: 26', vlak: true };
    // Edge strip 100 mm wide around a 10 x 6 m roof: centre (5000, 3000) is empty.
    const ring = [...rand(51, 0, 0, 10_000, 100), ...rand(51, 0, 5900, 10_000, 6000), ...rand(51, 0, 0, 100, 6000), ...rand(51, 9900, 0, 10_000, 6000)];
    const [g4] = legBladAan([{ vlak: vlakUitTekst('P:z=6170'), lijnen: ring }], { plannen: 'wereld' });
    const t = tagAnnotaties([g4], { onderdelen: new Map([[51, rand1]]), perSnede: { P: '^DR' } }).find((x) => x.soort === 'tekst') as { p: { x: number; y: number } };
    expect(Math.min(t.p.y, 6000 - t.p.y, t.p.x, 10_000 - t.p.x)).toBeLessThanOrEqual(100);
  });
  it('moves a floor tag up rather than sideways when two floors share a centre line', () => {
    const v1: TagElement = { elementId: 6, naam: '01F41', tekst: '01F41 / MV: 11', vlak: true };
    const v2: TagElement = { elementId: 7, naam: '01F41-S-3', tekst: '01F41-S-3 / MV: 11', vlak: true };
    const [g5] = legBladAan([{ vlak: vlakUitTekst('P:z=2950', 400), lijnen: [...rand(61, 0, 0, 3000, 2000), ...rand(71, 3000, 0, 6000, 2000)].map((l) => ({ ...l, soort: 'zicht' as const })) }], { plannen: 'wereld' });
    // Wide text at a small spacing: side by side they would overlap.
    const t = tagAnnotaties([g5], { onderdelen: new Map([[61, v1], [71, v2]]), perSnede: { P: '^01F' }, teksthoogte: 400 })
      .filter((x) => x.soort === 'tekst') as { p: { x: number; y: number } }[];
    expect(t[0].p).toEqual({ x: 1500, y: 1000 });
    expect(t[1].p.x).toBe(4500);
    expect(t[1].p.y).not.toBe(1000);
  });
  it('sizes the box for the text width factor and writes it as group 41', () => {
    const breed = tagKader('00E02 / MV: 02', { x: 0, y: 0 }, 0, 150);
    const smal = tagKader('00E02 / MV: 02', { x: 0, y: 0 }, 0, 150, 0.7);
    const marge = 2 * 0.35 * 150;
    expect(smal[1].x - smal[0].x - marge).toBeCloseTo(0.7 * (breed[1].x - breed[0].x - marge));
    const dxf = schrijfDxf([], { tekstbreedte: 0.7, annotaties: tagAnnotatie('00E02', { x: 0, y: 0 }, 0, 150, 0.7) });
    expect(dxf).toMatch(/\n 41\n0\.7\n/);
  });
  it('stacks the lines of a multi-line tag inside one taller box', () => {
    const a = tagAnnotatie('SR1: 606\nSR2: 510', { x: 0, y: 0 }, 0, 100);
    const t = a.filter((x) => x.soort === 'tekst') as { waarde: string; p: { x: number; y: number } }[];
    expect(t.map((x) => [x.waarde, x.p.y])).toEqual([['SR1: 606', 80], ['SR2: 510', -80]]);
    const kader = (a.find((x) => x.soort === 'veelhoek') as { punten: { y: number }[] }).punten;
    expect(Math.max(...kader.map((k) => k.y)) - Math.min(...kader.map((k) => k.y))).toBeCloseTo(330);
  });
  it('uses the per-section part map for that section only', () => {
    const per = new Map([[11, { elementId: 11, naam: '00E02', tekst: '7', vlak: false }]]);
    const a = tagAnnotaties([g], { onderdelen, perSnede: { P: '^00' }, onderdelenPerSnede: { P: per } });
    expect(a.find((x) => x.soort === 'tekst')).toMatchObject({ waarde: '7' });
  });
  it('writes box, frame and rotated text on their own layers', () => {
    const dxf = schrijfDxf([], { annotaties: tagAnnotaties([g], { onderdelen, perSnede: { P: '.' } }) });
    for (const laag of ['WANDTAG', 'WANDTAG_KADER', 'WANDTAG_VLAK']) expect(dxf).toContain(`\n${laag}\n`);
    expect(dxf).toContain('\nSOLID\n');
    expect(dxf).toMatch(/\n 50\n90(\.0)?\n/);
  });
});
