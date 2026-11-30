/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * The assembly order in the Gantt panel (fork feature). `showMontageInGantt`
 * puts one bar per assembly step in the schedule store (`setScheduleData`,
 * not `commitGeneratedSchedule`: nothing is marked as a model change, so an
 * IFC export carries no tasks). `useMontageGanttSync` then keeps the Gantt
 * timeline and the assembly bar in step: a step change moves the Gantt
 * playhead; scrubbing or playing in the Gantt moves the assembly. The
 * schedule's own 4D animation stays off: the assembly overlay draws the
 * model, with its own choices (anchors, filters, earlier steps in grey).
 */

import { useEffect } from 'react';
import type { ScheduleExtraction } from '@ifc-lite/parser';
import { useViewerStore } from '@/store';
import { getAllModelEntries } from '@/sdk/adapters/model-compat';
import { parseIsoDate, resolveScheduleSourceModelId } from '@/store/slices/schedule-edit-helpers';
import { planMontage, type MontagePlan, type MontageStore } from '@/lib/montage/sequence';
import { montageSchedule, montageScheduleId, stepAtTime, timeForStep } from '@/lib/montage/schedule';
import { useMontageStore } from '@/lib/montage/montage-store';

export type ShowInGanttResult = 'ok' | 'hasSchedule' | 'noModel';

/** The model already carries a schedule of its own (IfcTask): never overwrite it. */
function hasOwnSchedule(data: ScheduleExtraction | null): boolean {
  return !!data && data.workSchedules[0]?.globalId !== montageScheduleId() && data.tasks.some((t) => t.expressId > 0);
}

export function showMontageInGantt(scheduleName: string): ShowInGanttResult {
  const state = useViewerStore.getState();
  if (hasOwnSchedule(state.scheduleData)) return 'hasSchedule';
  const entries = getAllModelEntries({ models: state.models, ifcDataStore: state.ifcDataStore });
  const sourceId = resolveScheduleSourceModelId(state.models, state.activeModelId) || entries[0]?.[0];
  const store = entries.find(([id]) => id === sourceId)?.[1].ifcDataStore as unknown as MontageStore | null | undefined;
  if (!store) return 'noModel';
  const start = new Date();
  start.setHours(8, 0, 0, 0);
  state.setAnimationEnabled(false);
  state.setScheduleData(montageSchedule(planMontage(store), start.getTime(), scheduleName));
  state.setGanttPanelVisible(true);
  return 'ok';
}

/**
 * Take the assembly schedule out of the Gantt again (panel closed). The viewer
 * counts a generated schedule as an unexported change ("Export modified IFC"
 * and a leave-page prompt), so it must not outlive the assembly panel. A
 * schedule of the model itself is left alone.
 */
export function removeMontageFromGantt(): void {
  const state = useViewerStore.getState();
  if (state.scheduleData?.workSchedules[0]?.globalId !== montageScheduleId()) return;
  state.setScheduleData(null);
  state.setGanttPanelVisible(false);
}

interface Link { startMs: number; mvs: number[] }

/** Start and per-bar MV of the assembly schedule, or null when another schedule is shown. */
function linkOf(data: ScheduleExtraction | null): Link | null {
  if (!data || data.workSchedules[0]?.globalId !== montageScheduleId() || !data.tasks.length) return null;
  // Same reading as the Gantt (time-zone-less dates are UTC), so both sides agree on the bars.
  const startMs = parseIsoDate(data.tasks[0].taskTime?.scheduleStart);
  if (startMs === undefined) return null;
  return { startMs, mvs: data.tasks.map((t) => Number(/\d+/.exec(t.identification ?? '')?.[0] ?? NaN)) };
}

/** Keeps the Gantt playhead and the assembly step together. Mount once, next to the playback. */
export function useMontageGanttSync(plan: MontagePlan): void {
  const active = useMontageStore((s) => s.active);
  const step = useMontageStore((s) => s.step);
  const scheduleData = useViewerStore((s) => s.scheduleData);

  // Assembly -> Gantt: move the playhead to the middle of the step's bar.
  useEffect(() => {
    const link = active ? linkOf(scheduleData) : null;
    if (!link) return;
    const mv = plan.steps[step - 1]?.mv;
    const bar = step === 0 ? 0 : link.mvs.indexOf(mv as number) + 1;
    if (step > 0 && bar === 0) return;
    const viewer = useViewerStore.getState();
    if (stepAtTime(link.startMs, viewer.playbackTime, link.mvs.length) !== bar) viewer.seekSchedule(timeForStep(link.startMs, bar));
  }, [active, plan, step, scheduleData]);

  // Gantt -> assembly: scrubbing moves the step; Play in the Gantt plays the assembly.
  useEffect(() => {
    if (!active) return;
    return useViewerStore.subscribe((s, prev) => {
      const link = linkOf(s.scheduleData);
      if (!link) return;
      const m = useMontageStore.getState();
      if (s.animationEnabled) s.setAnimationEnabled(false);
      if (s.playbackIsPlaying && !prev.playbackIsPlaying) {
        s.pauseSchedule();
        m.setPlaying(true);
        return;
      }
      if (s.playbackTime === prev.playbackTime) return;
      const bar = stepAtTime(link.startMs, s.playbackTime, link.mvs.length);
      const target = bar === 0 ? 0 : plan.steps.findIndex((x) => x.mv === link.mvs[bar - 1]) + 1;
      if ((bar === 0 || target > 0) && target !== m.step) {
        if (m.playing) m.setPlaying(false);
        m.goTo(target);
      }
    });
  }, [active, plan]);
}
