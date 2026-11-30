/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Assembly animation wiring: the plan of the loaded models (federated global
 * ids), the 'montage' overlay layer for the current step, the playback timer
 * and the optional camera follow (`montageFollow.ts`). The overlay compositor in ViewerLayout does
 * the actual hide/colour writes, exactly as for the 4D schedule animation.
 */

import { useEffect, useMemo } from 'react';
import { useViewerStore } from '@/store';
import { getAllModelEntries } from '@/sdk/adapters/model-compat';
import { mergePlans, planMontage, type MontagePlan, type MontageStore } from '@/lib/montage/sequence';
import { montageFrame } from '@/lib/montage/frame';
import { BASE_STEP_MS, useMontageStore } from '@/lib/montage/montage-store';
import { followStep } from './montageFollow';
import { useMontageGanttSync } from './montageGantt';

export const MONTAGE_LAYER_ID = 'montage';
/** Above the schedule animation (100) and chart colours. */
const MONTAGE_LAYER_PRIORITY = 120;

const EMPTY_PLAN: MontagePlan = { steps: [], unnumbered: [], excluded: [] };
let cached: { models: unknown; ifcDataStore: unknown; plan: MontagePlan } | null = null;

/** Plan of every loaded model, ids translated to the renderer's global id space. */
export function useMontagePlan(): MontagePlan {
  const models = useViewerStore((s) => s.models);
  const ifcDataStore = useViewerStore((s) => s.ifcDataStore);
  return useMemo(() => {
    // The panel and the toolbar both ask; plan the same models once.
    if (cached && cached.models === models && cached.ifcDataStore === ifcDataStore) return cached.plan;
    const state = useViewerStore.getState();
    const plans: MontagePlan[] = [];
    for (const [modelId, model] of getAllModelEntries({ models, ifcDataStore })) {
      const store = model.ifcDataStore as unknown as MontageStore | null;
      if (!store) continue;
      const g = (ids: number[]) => ids.map((id) => state.toGlobalId(modelId, id));
      const plan = planMontage(store);
      plans.push({
        steps: plan.steps.map((s) => ({ mv: s.mv, elements: s.elements.map((e) => ({ ...e, id: state.toGlobalId(modelId, e.id), partIds: g(e.partIds) })) })),
        unnumbered: plan.unnumbered.map((e) => ({ ...e, partIds: g(e.partIds) })),
        excluded: plan.excluded.map((e) => ({ ...e, partIds: g(e.partIds) })),
      });
    }
    const plan = plans.length ? mergePlans(plans) : EMPTY_PLAN;
    cached = { models, ifcDataStore, plan };
    return plan;
  }, [models, ifcDataStore]);
}

/** Drives the 3D view while the assembly panel is open. Mount once (viewport toolbar). */
export function useMontagePlayback(plan: MontagePlan): void {
  const { active, step, playing, speed, kinds, showUnnumbered, previous, followCamera, setStepCount } = useMontageStore();

  useEffect(() => { setStepCount(plan.steps.length); }, [plan, setStepCount]);
  useMontageGanttSync(plan);

  useEffect(() => {
    const viewer = useViewerStore.getState();
    if (!active) { viewer.removeOverlayLayer(MONTAGE_LAYER_ID); return; }
    const frame = montageFrame(plan, step, { kinds, showUnnumbered, previous });
    viewer.registerOverlayLayer({
      id: MONTAGE_LAYER_ID,
      priority: MONTAGE_LAYER_PRIORITY,
      hiddenIds: frame.hiddenIds,
      colorOverrides: frame.colorOverrides.size ? frame.colorOverrides : null,
    });
  }, [active, plan, step, kinds, showUnnumbered, previous]);

  // Follow on a step change only, not when a filter or the colours change.
  useEffect(() => {
    if (active && followCamera && step > 0) followStep(plan, step);
  }, [active, plan, step, followCamera]);

  useEffect(() => () => { useViewerStore.getState().removeOverlayLayer(MONTAGE_LAYER_ID); }, []);

  useEffect(() => {
    if (!active || !playing) return;
    const timer = window.setTimeout(() => {
      const s = useMontageStore.getState();
      if (s.step >= s.stepCount) s.setPlaying(false);
      else {
        s.goTo(s.step + 1);
        if (s.step + 1 >= s.stepCount) s.setPlaying(false);
      }
    }, BASE_STEP_MS / speed);
    return () => window.clearTimeout(timer);
  }, [active, playing, step, speed]);
}
