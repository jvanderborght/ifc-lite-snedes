/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { STEP_MS, montageSchedule, montageScheduleId, stepAtTime, timeForStep } from './schedule.js';
import type { MontagePlan } from './sequence.js';

const element = (id: number, name: string, mv: number, partIds: number[]) => ({ id, name, kind: 'exterior' as const, mv, mvSource: 'code' as const, partIds });
const plan: MontagePlan = {
  steps: [
    { mv: 1, elements: [element(1, '00E01', 1, [1, 10, 11])] },
    { mv: 23, elements: [element(3, '00GVB23-1', 23, [3, 13]), element(4, '00GVB23-2', 23, [4, 14])] },
  ],
  unnumbered: [],
  excluded: [],
};
const start = new Date(2026, 10, 30, 8, 0, 0).getTime();

describe('montageSchedule', () => {
  const s = montageSchedule(plan, start, 'Assembly');

  it('makes one chained one-hour task per step with the parts of its elements', () => {
    assert.equal(s.tasks.length, 2);
    assert.equal(s.tasks[0].name, 'MV 1 · 00E01');
    assert.equal(s.tasks[1].name, 'MV 23 · 00GVB23-1, 00GVB23-2');
    assert.deepEqual(s.tasks[1].productExpressIds, [3, 13, 4, 14]);
    assert.equal(s.tasks[0].taskTime?.scheduleStart, '2026-11-30T08:00:00');
    assert.equal(s.tasks[1].taskTime?.scheduleFinish, '2026-11-30T10:00:00');
    assert.equal(s.sequences.length, 1);
    assert.equal(s.sequences[0].relatingTaskGlobalId, s.tasks[0].globalId);
    assert.equal(s.sequences[0].sequenceType, 'FINISH_START');
  });

  it('is deterministic and recognisable by its schedule id', () => {
    assert.deepEqual(montageSchedule(plan, start, 'Assembly'), s);
    assert.equal(s.workSchedules[0].globalId, montageScheduleId());
    assert.deepEqual(s.workSchedules[0].taskGlobalIds, s.tasks.map((t) => t.globalId));
  });
});

describe('timeForStep / stepAtTime', () => {
  it('round-trips every step', () => {
    for (let step = 0; step <= 2; step++) assert.equal(stepAtTime(start, timeForStep(start, step), 2), step);
  });
  it('clamps outside the schedule', () => {
    assert.equal(stepAtTime(start, start - 1000, 2), 0);
    assert.equal(stepAtTime(start, start + 10 * STEP_MS, 2), 2);
  });
});
