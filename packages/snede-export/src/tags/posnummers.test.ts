/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { describe, expect, it } from 'vitest';
import type { MeshData } from '@ifc-lite/geometry';
import { koppelWaarden, onderdeelMiddens, tagPerOnderdeel, voegSamen } from './posnummers.js';

describe('onderdeelMiddens', () => {
  it('returns the bounding-box centre in IFC world mm (renderer is Y-up metres)', () => {
    // Render (x, y, z) = world (x, z, -y), metres; origin added to positions.
    const mesh = { expressId: 5, origin: [1, 0, 0], positions: new Float32Array([0, 0, 0, 2, 0.1, -4]) } as unknown as MeshData;
    const [p] = onderdeelMiddens([mesh], undefined, new Set([5]), () => 'STELREGEL 1');
    expect(p).toMatchObject({ id: 5, naam: 'STELREGEL 1' });
    expect(p.m.x).toBeCloseTo(2000);
    expect(p.m.y).toBeCloseTo(2000);
    expect(p.m.z).toBeCloseTo(50);
  });
});

describe('koppelWaarden', () => {
  const doel = [
    { id: 1, naam: 'STELREGEL 1', m: { x: 1000, y: 0, z: 45 } },
    { id: 2, naam: 'STELREGEL 2', m: { x: 5000, y: 0, z: 45 } },
    { id: 3, naam: 'STELREGEL 1', m: { x: 9000, y: 0, z: 45 } },
  ];
  const bron = [
    { id: 11, naam: 'STELREGEL 1', m: { x: 1003, y: 2, z: 45 }, waarde: '4' },
    { id: 12, naam: 'STELREGEL 1', m: { x: 5000, y: 0, z: 45 }, waarde: '9' },     // other name: no match for 2
    { id: 13, naam: 'STELREGEL 1', m: { x: 9000, y: 0, z: 45 }, waarde: '-1' },    // unnumbered
  ];
  it('matches on name and position within the tolerance, skipping -1', () => {
    expect(koppelWaarden(doel, bron, 20)).toEqual(new Map([[1, '4']]));
  });
  it('joins stacked parts into one label, one partner per part; a loner keeps its own', () => {
    const p = (id: number, x: number, z: number) => ({ id, naam: '', m: { x, y: 0, z } });
    const tekst = voegSamen([
      { label: 'SR1', plekken: [p(1, 0, 67), p(2, 5000, 67)], waarden: new Map([[1, '606'], [2, '607']]) },
      { label: 'SR2', plekken: [p(3, 20, 22), p(4, 9000, 22)], waarden: new Map([[3, '510'], [4, '511']]) },
    ], 150);
    expect(tekst).toEqual(new Map([[1, 'SR1: 606\nSR2: 510'], [2, 'SR1: 607'], [4, 'SR2: 511']]));
  });
  it('builds one tag per part, filtered by its element name', () => {
    const el = { elementId: 100, naam: 'SR-W1', tekst: 'SR-W1', vlak: false };
    const m = tagPerOnderdeel(new Map([[1, el]]), new Map([[1, '4'], [2, '5']]));
    expect([...m]).toEqual([[1, { elementId: 1, naam: 'SR-W1', tekst: '4', vlak: false }]]);
  });
});
