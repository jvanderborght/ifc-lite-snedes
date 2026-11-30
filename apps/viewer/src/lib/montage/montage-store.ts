/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Playback state of the assembly animation (fork feature). A small store of
 * its own, like the tour store: the panel and the viewport toolbar share it,
 * nothing else reads it, so it stays out of the viewer slices.
 */

import { create } from 'zustand';
import { MONTAGE_KINDS, type MontageKind } from './sequence';

/** Real milliseconds per step at speed 1×. */
export const BASE_STEP_MS = 1500;
export const SPEEDS = [0.5, 1, 2, 4] as const;

export interface MontageState {
  /** The panel is open: the toolbar shows and the overlay layer is active. */
  active: boolean;
  /** 0 = before the first element; i = steps[0..i-1] standing. */
  step: number;
  stepCount: number;
  playing: boolean;
  speed: number;
  kinds: ReadonlySet<MontageKind>;
  showUnnumbered: boolean;
  previous: 'material' | 'grey';
  followCamera: boolean;
  recording: boolean;

  setActive(active: boolean): void;
  setStepCount(count: number): void;
  goTo(step: number): void;
  toggleKind(kind: MontageKind): void;
  setPlaying(playing: boolean): void;
  patch(p: Partial<Pick<MontageState, 'speed' | 'showUnnumbered' | 'previous' | 'followCamera' | 'recording'>>): void;
}

const clamp = (step: number, count: number): number => Math.max(0, Math.min(count, Math.round(step)));

export const useMontageStore = create<MontageState>((set) => ({
  active: false,
  step: 0,
  stepCount: 0,
  playing: false,
  speed: 1,
  kinds: new Set(MONTAGE_KINDS),
  showUnnumbered: true,
  previous: 'grey',
  followCamera: false,
  recording: false,

  setActive: (active) => set(active ? { active } : { active, playing: false }),
  setStepCount: (stepCount) => set((s) => ({ stepCount, step: clamp(s.step, stepCount) })),
  goTo: (step) => set((s) => ({ step: clamp(step, s.stepCount) })),
  toggleKind: (kind) => set((s) => {
    const kinds = new Set(s.kinds);
    if (kinds.has(kind)) kinds.delete(kind); else kinds.add(kind);
    return { kinds };
  }),
  // Play from the end restarts at the beginning.
  setPlaying: (playing) => set((s) => (playing && s.step >= s.stepCount ? { playing, step: 0 } : { playing })),
  patch: (p) => set(p),
}));
