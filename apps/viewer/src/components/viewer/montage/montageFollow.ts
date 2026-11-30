/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * "Follow" for the assembly animation: turn and move the camera so the
 * element of the current step is in view (see `lib/montage/view.ts` for the
 * choice of direction). Element boxes come from the loaded meshes, placed
 * like the viewport places them, and are cached per plan.
 */

import type { MeshData } from '@ifc-lite/geometry';
import { useViewerStore } from '@/store';
import { getGlobalRenderer } from '@/hooks/useBCF';
import { createPlacedEntityBoundsLookup } from '@/lib/model-placement/selection-bounds';
import { followView, unionBoxes, type Box } from '@/lib/montage/view';
import type { MontagePlan } from '@/lib/montage/sequence';

const FOLLOW_MS = 700;

interface Boxes { steps: (Box | null)[]; building: Box | null }
const cache = new WeakMap<MontagePlan, Boxes>();

function allMeshes(): MeshData[] {
  const state = useViewerStore.getState();
  if (state.models.size > 0) return [...state.models.values()].flatMap((m) => m.geometryResult?.meshes ?? []);
  return state.geometryResult?.meshes ?? [];
}

function boxesFor(plan: MontagePlan): Boxes {
  const hit = cache.get(plan);
  if (hit) return hit;
  const boundsOf = createPlacedEntityBoundsLookup(allMeshes());
  const boxOfIds = (ids: readonly number[]) => unionBoxes(ids.map((id) => boundsOf(id)));
  const steps = plan.steps.map((s) => unionBoxes(s.elements.map((e) => boxOfIds(e.partIds))));
  const boxes = { steps, building: unionBoxes(steps) };
  // Geometry may still be streaming: only keep a complete answer.
  if (steps.every(Boolean)) cache.set(plan, boxes);
  return boxes;
}

/** Turn the camera to the element of step `stepIndex` (1-based). */
export function followStep(plan: MontagePlan, stepIndex: number): void {
  const step = plan.steps[stepIndex - 1];
  const camera = getGlobalRenderer()?.getCamera();
  if (!step || !camera) return;
  const { steps, building } = boxesFor(plan);
  const element = steps[stepIndex - 1];
  if (!element || !building) {
    // No mesh boxes (yet): frame in the current direction instead.
    useViewerStore.getState().cameraCallbacks?.frameEntities?.(step.elements.flatMap((e) => e.partIds));
    return;
  }
  // Keep the current azimuth for an element at the building centre.
  const pos = camera.getPosition(), target = camera.getTarget();
  const dx = pos.x - target.x, dz = pos.z - target.z, len = Math.hypot(dx, dz);
  const fallback = len > 1e-6 ? { x: dx / len, z: dz / len } : undefined;
  const view = followView(step.elements[0].kind, element, building, camera.getFOV(), fallback);
  void camera.animateTo(view.position, view.target, FOLLOW_MS);
}
