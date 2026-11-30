/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * The assembly order as a schedule for the Gantt panel: one task per
 * assembly step (MV), all of equal length, chained finish-to-start, each
 * controlling the parts of its elements. Not a real planning: one step is one
 * bar of `STEP_MS`, so the Gantt's time axis is the step axis. The Gantt
 * timeline and the assembly playback bar are kept in step through
 * `timeForStep` / `stepAtTime`.
 *
 * Pure. Product ids are the model's LOCAL express ids (the schedule layer
 * translates them to global ids itself).
 */

import type { ScheduleExtraction, ScheduleTaskInfo, ScheduleSequenceInfo } from '@ifc-lite/parser';
import { deterministicGlobalId } from '@ifc-lite/parser';
import type { MontagePlan } from './sequence';

/** One assembly step = one hour on the Gantt time axis. */
export const STEP_MS = 3_600_000;
export const MONTAGE_SCHEDULE_SEED = 'ifc-lite-montage';

const pad = (n: number) => String(n).padStart(2, '0');
function localIso(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export function montageScheduleId(): string {
  return deterministicGlobalId(`${MONTAGE_SCHEDULE_SEED}|schedule`);
}

/** `startMs`: the start of step 1 (local time). */
export function montageSchedule(plan: MontagePlan, startMs: number, scheduleName: string): ScheduleExtraction {
  const scheduleId = montageScheduleId();
  const tasks: ScheduleTaskInfo[] = plan.steps.map((step, i) => {
    const names = step.elements.map((e) => e.name).join(', ');
    return {
      expressId: 0,
      globalId: deterministicGlobalId(`${MONTAGE_SCHEDULE_SEED}|task|${step.mv}|${names}`),
      name: `MV ${step.mv} · ${names}`,
      identification: `MV ${step.mv}`,
      objectType: 'Generated',
      isMilestone: false,
      predefinedType: 'CONSTRUCTION',
      taskTime: {
        scheduleStart: localIso(startMs + i * STEP_MS),
        scheduleFinish: localIso(startMs + (i + 1) * STEP_MS),
        scheduleDuration: 'PT1H',
        durationType: 'WORKTIME',
      },
      childGlobalIds: [],
      productExpressIds: step.elements.flatMap((e) => e.partIds),
      productGlobalIds: [],
      controllingScheduleGlobalIds: [scheduleId],
    };
  });
  const sequences: ScheduleSequenceInfo[] = tasks.slice(1).map((task, i) => ({
    globalId: deterministicGlobalId(`${MONTAGE_SCHEDULE_SEED}|seq|${tasks[i].globalId}|${task.globalId}`),
    relatingTaskGlobalId: tasks[i].globalId,
    relatedTaskGlobalId: task.globalId,
    sequenceType: 'FINISH_START',
  }));
  return {
    workSchedules: [{
      expressId: 0,
      globalId: scheduleId,
      kind: 'WorkSchedule',
      name: scheduleName,
      creationDate: localIso(startMs),
      startTime: localIso(startMs),
      finishTime: localIso(startMs + tasks.length * STEP_MS),
      predefinedType: 'PLANNED',
      taskGlobalIds: tasks.map((t) => t.globalId),
    }],
    tasks,
    sequences,
    workCalendars: [],
    hasSchedule: true,
  };
}

/** Playback time that shows step `step` (0 = before the first element): the middle of its bar. */
export function timeForStep(startMs: number, step: number): number {
  return step <= 0 ? startMs : startMs + (step - 0.5) * STEP_MS;
}

/** The step a Gantt playback time falls in, clamped to 0..stepCount. */
export function stepAtTime(startMs: number, time: number, stepCount: number): number {
  if (time <= startMs) return 0;
  return Math.min(stepCount, Math.floor((time - startMs) / STEP_MS) + 1);
}
