/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';
import { legBladAan } from '../blad.js';
import { schrijfDxf } from '../dxf.js';
import type { Lijn } from '../genereer.js';
import { vlakUitTekst } from '../vlak.js';
import { asAnnotaties, assenVoorHoogte, leesAssen, type AsLijn, type AsStore } from './assen.js';

// Grid 1 at z 0 and grid 2 at z 3000, same footprint; grid 3 at z 0 far away.
const as = (rasterId: number, tag: string, x0: number, y0: number, x1: number, y1: number, z: number): AsLijn =>
  ({ rasterId, tag, a: { x: x0, y: y0, z }, b: { x: x1, y: y1, z } });
const lijnen = [
  as(1, 'Y1', 0, 0, 0, 9000, 0), as(1, 'X1', 0, 0, 6000, 0, 0),
  as(2, 'Y1', 0, 0, 0, 9000, 3000), as(2, 'X1', 0, 0, 6000, 0, 3000),
  as(3, 'Y1', 0, -50000, 0, -41000, 0),
];

describe('leesAssen', () => {
  it('reads tags and polyline ends of an unplaced grid in mm', () => {
    const e: Record<number, { type: string; attributes: unknown[] }> = {
      10: { type: 'IFCGRID', attributes: ['g', 1, '', '', null, null, 11, [20], [], null] },
      20: { type: 'IFCGRIDAXIS', attributes: ['Y1', 21, '.F.'] },
      21: { type: 'IFCPOLYLINE', attributes: [[22, 23]] },
      22: { type: 'IFCCARTESIANPOINT', attributes: [[0, 1, -195]] },
      23: { type: 'IFCCARTESIANPOINT', attributes: [[0, 9472, -195]] },
    };
    const store: AsStore = { entityIndex: { byType: { get: (k) => (k === 'IFCGRID' ? [10] : undefined) } }, getEntity: (id) => e[id] ?? null };
    expect(leesAssen(store)).toEqual({
      lijnen: [{ rasterId: 10, tag: 'Y1', a: { x: 0, y: 1, z: -195 }, b: { x: 0, y: 9472, z: -195 } }], overgeslagen: 0,
    });
  });
});

describe('assenVoorHoogte', () => {
  it('takes per footprint the highest level at or below the plan', () => {
    expect(new Set(assenVoorHoogte(lijnen, 1000).map((l) => l.rasterId))).toEqual(new Set([1, 3]));
    expect(new Set(assenVoorHoogte(lijnen, 4000).map((l) => l.rasterId))).toEqual(new Set([2, 3]));
    expect(new Set(assenVoorHoogte(lijnen, -500).map((l) => l.rasterId))).toEqual(new Set([1, 3]));
  });
});

describe('asAnnotaties', () => {
  // Ten cut pieces inside grid 1/2, and one stray piece that stretches the extents over grid 3.
  const rand: Lijn[] = [
    ...Array.from({ length: 10 }, (_, i): Lijn => ({ soort: 'snede', ifcType: 'IfcWall', entityId: 1, a: { x: 100, y: i * 900 }, b: { x: 300, y: i * 900 } })),
    { soort: 'snede', ifcType: 'IfcPlate', entityId: 2, a: { x: 0, y: -60000 }, b: { x: 10, y: -60000 } },
  ];
  const [g] = legBladAan([{ vlak: vlakUitTekst('P:z=1000'), lijnen: rand }], { plannen: 'wereld' });
  const a = asAnnotaties([g], { lijnen, overstek: 1000, straal: 300 });

  it('draws the overlapping grid only, extended, with a tag circle at both ends', () => {
    const lijn = a.filter((x) => x.soort === 'lijn');
    expect(lijn).toHaveLength(2);
    expect(lijn[0]).toMatchObject({ a: { x: 0, y: -1000 }, b: { x: 0, y: 10_000 } });
    expect(a.filter((x) => x.soort === 'cirkel')).toHaveLength(4);
    expect(a.find((x) => x.soort === 'cirkel')).toMatchObject({ m: { x: 0, y: -1300 } });
    expect(a.filter((x) => x.soort === 'tekst').map((x) => (x as { waarde: string }).waarde).sort()).toEqual(['X1', 'X1', 'Y1', 'Y1']);
  });
  it('writes dashed axes and circles as bulged polylines', () => {
    const dxf = schrijfDxf([], { annotaties: a });
    expect(dxf).toContain('\nASSEN\n');
    expect(dxf).toContain('\nASLABEL\n');
    expect(dxf).toMatch(/\n 42\n1(\.0)?\n/);
  });
});
