/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { RelationshipType } from '@ifc-lite/data';
import { assemblyNumber, kindFromCode, mergePlans, planMontage, type MontageStore } from './sequence.js';
import { CURRENT_COLOR, PREVIOUS_COLOR, montageFrame, stepSummary } from './frame.js';

interface FakeEntity {
  type: string;
  name: string;
  description?: string;
  rawDescription?: string;
  information?: string;
  level?: string;
  children?: number[];
  /** Openings voiding this element (IfcRelVoidsElement). */
  voids?: number[];
  /** Doors/windows filling this opening (IfcRelFillsElement). */
  fills?: number[];
}

function fakeStore(entities: Record<number, FakeEntity>): MontageStore {
  const parentOf = new Map<number, number>();
  for (const [id, e] of Object.entries(entities)) for (const c of e.children ?? []) parentOf.set(c, Number(id));
  return {
    entities: {
      getName: (id) => entities[id]?.name ?? '',
      getDescription: (id) => entities[id]?.description ?? '',
    },
    entityIndex: {
      byType: {
        get: (key) => Object.entries(entities).filter(([, e]) => e.type === key).map(([id]) => Number(id)),
      },
    },
    relationships: {
      getRelated: (id, rel, direction) => {
        if (rel === RelationshipType.VoidsElement) return direction === 'forward' ? entities[id]?.voids ?? [] : [];
        if (rel === RelationshipType.FillsElement) return direction === 'forward' ? entities[id]?.fills ?? [] : [];
        if (rel !== RelationshipType.Aggregates) return [];
        if (direction === 'forward') return entities[id]?.children ?? [];
        const p = parentOf.get(id);
        return p === undefined ? [] : [p];
      },
    },
    getProperties: (id) => [
      { name: 'Additional information', properties: [{ name: 'Information', value: entities[id]?.information ?? '' }] },
      { name: 'Constraints', properties: [{ name: 'Level', value: entities[id]?.level ?? '' }] },
    ],
    getEntity: (id) => ({ attributes: [null, null, null, entities[id]?.rawDescription ?? null] }),
  };
}

const sorted = (ids: Iterable<number>): number[] => [...ids].sort((a, b) => a - b);

describe('assemblyNumber', () => {
  it('takes Information first, then Description, then the code', () => {
    assert.deepEqual(assemblyNumber('00E05', '12', '7'), { mv: 12, source: 'information' });
    assert.deepEqual(assemblyNumber('01F14', '', 'MV: 9'), { mv: 9, source: 'description' });
    assert.deepEqual(assemblyNumber('00E05', '', '00E05'), { mv: 5, source: 'code' });
    assert.deepEqual(assemblyNumber('G01_23E05', '', ''), { mv: 5, source: 'code' });
    assert.deepEqual(assemblyNumber('00GVB23-2', '', '@(Description)'), { mv: 23, source: 'code' });
  });
  it('gives none for anchors and other free names', () => {
    assert.equal(assemblyNumber('02 L-ANKERS 001', '', ''), null);
    assert.equal(assemblyNumber('00 - LEVEREN DOOR BOTS', '', ''), null);
  });
});

describe('kindFromCode', () => {
  it('maps the letters of the element code', () => {
    assert.equal(kindFromCode('00E01'), 'exterior');
    assert.equal(kindFromCode('00I03'), 'interior');
    assert.equal(kindFromCode('01B07'), 'interior');
    assert.equal(kindFromCode('00PE04'), 'party');
    assert.equal(kindFromCode('00A17'), 'beam');
    assert.equal(kindFromCode('01FB12'), 'floor');
    assert.equal(kindFromCode('00R18'), 'roof');
    assert.equal(kindFromCode('00GVB23-1'), 'loose');
    assert.equal(kindFromCode('02 L-ANKERS 001'), 'loose');
  });
});

describe('planMontage', () => {
  const store = fakeStore({
    1: { type: 'IFCWALL', name: '00E02', children: [10, 11] },
    2: { type: 'IFCWALL', name: '00I01', information: '3', children: [12] },
    3: { type: 'IFCSLAB', name: '00GVB23-1', children: [13] },
    4: { type: 'IFCSLAB', name: '00GVB23-2', children: [14] },
    5: { type: 'IFCSLAB', name: '02 L-ANKERS 001', children: [15] },
    6: { type: 'IFCSLAB', name: '00 - LEVEREN DOOR BOTS', level: '60 Ter info - niet meeleveren', children: [16] },
    7: { type: 'IFCSLAB', name: '01R04', rawDescription: '1', children: [17] },
    8: { type: 'IFCWALL', name: '' },
    10: { type: 'IFCBEAM', name: 'stijl', children: [18] },
    11: { type: 'IFCPLATE', name: 'plaat' },
    12: { type: 'IFCBEAM', name: 'stijl' },
    13: { type: 'IFCPLATE', name: 'p' }, 14: { type: 'IFCPLATE', name: 'p' }, 15: { type: 'IFCPLATE', name: 'anker' },
    16: { type: 'IFCPLATE', name: 'gips' }, 17: { type: 'IFCBEAM', name: 'balk' }, 18: { type: 'IFCPLATE', name: 'deel' },
  });
  const plan = planMontage(store);

  it('orders steps by assembly number, Information and raw Description overriding the code', () => {
    assert.deepEqual(plan.steps.map((s) => s.mv), [1, 2, 3, 23]);
    assert.equal(plan.steps[0].elements[0].name, '01R04');
    assert.equal(plan.steps[0].elements[0].mvSource, 'description');
    assert.equal(plan.steps[0].elements[0].kind, 'roof');
    assert.equal(plan.steps[2].elements[0].name, '00I01');
    assert.equal(plan.steps[2].elements[0].mvSource, 'information');
  });
  it('puts elements with the same number in one step', () => {
    assert.deepEqual(plan.steps[3].elements.map((e) => e.name), ['00GVB23-1', '00GVB23-2']);
  });
  it('collects every aggregated part, nested ones included', () => {
    assert.deepEqual(sorted(plan.steps[1].elements[0].partIds), [1, 10, 11, 18]);
  });
  it('takes the door filling an opening of the wall with the wall', () => {
    const withDoor = planMontage(fakeStore({
      1: { type: 'IFCWALL', name: '00I03', children: [10, 11] },
      10: { type: 'IFCBEAM', name: 'stijl', voids: [20] },
      11: { type: 'IFCDOOR', name: '' },
      // hsbCAD's second copy of the door: in the storey only, filling the wall's opening.
      20: { type: 'IFCOPENINGELEMENT', name: '', fills: [30] },
      30: { type: 'IFCDOOR', name: '974x2501' },
      40: { type: 'IFCBEAM', name: 'losse balk' },
    }));
    assert.deepEqual(sorted(withDoor.steps[0].elements[0].partIds), [1, 10, 11, 20, 30]);
  });
  it('keeps anchors as unnumbered and information-only elements as excluded', () => {
    assert.deepEqual(plan.unnumbered.map((e) => e.name), ['02 L-ANKERS 001']);
    assert.deepEqual(plan.excluded.map((e) => e.name), ['00 - LEVEREN DOOR BOTS']);
  });
  it('merges plans of several models by number', () => {
    const merged = mergePlans([plan, plan]);
    assert.deepEqual(merged.steps.map((s) => s.mv), [1, 2, 3, 23]);
    assert.equal(merged.steps[3].elements.length, 4);
  });
});

describe('montageFrame', () => {
  const plan = planMontage(fakeStore({
    1: { type: 'IFCWALL', name: '00E01', children: [10] },
    2: { type: 'IFCWALL', name: '00E02', children: [11] },
    3: { type: 'IFCSLAB', name: '00R03', children: [12] },
    4: { type: 'IFCSLAB', name: '02 L-ANKERS 001', children: [13] },
    5: { type: 'IFCSLAB', name: 'X', level: '60 Ter info - niet meeleveren', children: [14] },
    10: { type: 'IFCBEAM', name: 'a' }, 11: { type: 'IFCBEAM', name: 'b' }, 12: { type: 'IFCBEAM', name: 'c' },
    13: { type: 'IFCPLATE', name: 'd' }, 14: { type: 'IFCPLATE', name: 'e' },
  }));
  const all = new Set(['exterior', 'interior', 'party', 'beam', 'floor', 'roof', 'loose'] as const);

  it('shows only the context at step 0', () => {
    const f = montageFrame(plan, 0, { kinds: all, showUnnumbered: true, previous: 'grey' });
    assert.deepEqual(sorted(f.hiddenIds), [1, 2, 3, 5, 10, 11, 12, 14]);
    assert.equal(f.colorOverrides.size, 0);
  });
  it('highlights the current step and greys the earlier ones', () => {
    const f = montageFrame(plan, 2, { kinds: all, showUnnumbered: true, previous: 'grey' });
    assert.deepEqual(sorted(f.hiddenIds), [3, 5, 12, 14]);
    assert.deepEqual(f.colorOverrides.get(11), CURRENT_COLOR);
    assert.deepEqual(f.colorOverrides.get(10), PREVIOUS_COLOR);
    assert.deepEqual(sorted(f.currentIds), [2, 11]);
  });
  it('keeps material on earlier steps, hides filtered kinds and the anchors on request', () => {
    const f = montageFrame(plan, 3, { kinds: new Set(['exterior']), showUnnumbered: false, previous: 'material' });
    assert.equal(f.colorOverrides.has(10), false);
    assert.equal(f.hiddenIds.has(12), true);
    assert.equal(f.hiddenIds.has(13), true);
    assert.equal(f.hiddenIds.has(14), true);
  });
  it('summarises a step', () => {
    assert.deepEqual(stepSummary(plan, 3), { mv: 3, names: ['00R03'], kinds: ['roof'] });
    assert.equal(stepSummary(plan, 0), null);
  });
});
