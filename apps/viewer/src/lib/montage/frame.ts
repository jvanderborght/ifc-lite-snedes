/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * What the 3D view shows at one assembly step: elements of later steps are
 * hidden, the current step is highlighted, earlier steps keep their material
 * or turn grey. Elements whose kind is filtered out are hidden at every step;
 * information-only elements always.
 *
 * Step index 0 is "before the first element": only the context (anchors,
 * foundation, loose parts) is standing. Index i (1-based) shows steps[0..i-1].
 */

import type { MontageKind, MontagePlan } from './sequence';

export type RGBA = [number, number, number, number];

export interface MontageFrameOptions {
  /** Kinds shown; others are hidden at every step. */
  kinds: ReadonlySet<MontageKind>;
  /** Unnumbered elements (anchors) from step 0. */
  showUnnumbered: boolean;
  previous: 'material' | 'grey';
}

export const CURRENT_COLOR: RGBA = [0.96, 0.69, 0.13, 1];
export const PREVIOUS_COLOR: RGBA = [0.66, 0.67, 0.69, 1];

export interface MontageFrame {
  hiddenIds: Set<number>;
  colorOverrides: Map<number, RGBA>;
  /** Ids of the current step (for the camera). */
  currentIds: number[];
}

export function montageFrame(plan: MontagePlan, stepIndex: number, options: MontageFrameOptions): MontageFrame {
  const hiddenIds = new Set<number>();
  const colorOverrides = new Map<number, RGBA>();
  const currentIds: number[] = [];
  for (const e of plan.excluded) for (const id of e.partIds) hiddenIds.add(id);
  if (!options.showUnnumbered) for (const e of plan.unnumbered) for (const id of e.partIds) hiddenIds.add(id);
  plan.steps.forEach((step, i) => {
    const position = i + 1;
    for (const element of step.elements) {
      const hidden = position > stepIndex || !options.kinds.has(element.kind);
      for (const id of element.partIds) {
        if (hidden) { hiddenIds.add(id); continue; }
        if (position === stepIndex) { colorOverrides.set(id, CURRENT_COLOR); currentIds.push(id); }
        else if (options.previous === 'grey') colorOverrides.set(id, PREVIOUS_COLOR);
      }
    }
  });
  return { hiddenIds, colorOverrides, currentIds };
}

/** "MV 15 / 32 · 00E15" style summary of the current step, or null at step 0. */
export function stepSummary(plan: MontagePlan, stepIndex: number): { mv: number; names: string[]; kinds: MontageKind[] } | null {
  const step = plan.steps[stepIndex - 1];
  if (!step) return null;
  return { mv: step.mv, names: step.elements.map((e) => e.name), kinds: [...new Set(step.elements.map((e) => e.kind))] };
}
