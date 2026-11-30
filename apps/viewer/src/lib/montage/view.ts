/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Camera pose that shows the element of an assembly step, for "Follow".
 *
 * Framing in the current view direction is not enough: a wall placed behind
 * an earlier wall stays hidden. So the camera also turns:
 *  - an exterior wall is seen from outside, square to the wall, a little
 *    from above (nothing of the house stands in front of it there);
 *  - an interior or party wall is seen steeply from above, from its outer
 *    side, looking over the walls in front of it (the roof is not on yet);
 *  - roofs, floors, beams and loose items are seen obliquely from above, from
 *    the side of the building they are on.
 *
 * Pure: boxes in render coordinates (Y up), as the viewport's bounds lookup
 * gives them. Walls are taken as axis-parallel boxes: the thin horizontal
 * side of the box is the wall's normal.
 */

import type { MontageKind } from './sequence';

export interface Vec3 { x: number; y: number; z: number }
export interface Box { min: Vec3; max: Vec3 }

const DEG = Math.PI / 180;
const ELEVATION: Record<'exterior' | 'interior' | 'other', number> = { exterior: 20 * DEG, interior: 60 * DEG, other: 50 * DEG };
/** Smallest half-size framed (render units, metres): an element always shows some of its surroundings. */
export const MIN_RADIUS = 3.5;
const PADDING = 1.15;

export function unionBoxes(boxes: Iterable<Box | null | undefined>): Box | null {
  let out: Box | null = null;
  for (const b of boxes) {
    if (!b) continue;
    if (!out) { out = { min: { ...b.min }, max: { ...b.max } }; continue; }
    out.min.x = Math.min(out.min.x, b.min.x); out.min.y = Math.min(out.min.y, b.min.y); out.min.z = Math.min(out.min.z, b.min.z);
    out.max.x = Math.max(out.max.x, b.max.x); out.max.y = Math.max(out.max.y, b.max.y); out.max.z = Math.max(out.max.z, b.max.z);
  }
  return out;
}

const center = (b: Box): Vec3 => ({ x: (b.min.x + b.max.x) / 2, y: (b.min.y + b.max.y) / 2, z: (b.min.z + b.max.z) / 2 });

/** Unit horizontal direction from the building centre towards the element (the "outer side"). */
function outward(element: Box, building: Box, kind: MontageKind, fallback: { x: number; z: number }): { x: number; z: number } {
  const e = center(element), b = center(building);
  const dx = e.x - b.x, dz = e.z - b.z;
  const isWall = kind === 'exterior' || kind === 'interior' || kind === 'party';
  if (isWall) {
    // Square to the wall: along the thin horizontal side of its box.
    const thinAlongX = element.max.x - element.min.x < element.max.z - element.min.z;
    return thinAlongX ? { x: dx < 0 ? -1 : 1, z: 0 } : { x: 0, z: dz < 0 ? -1 : 1 };
  }
  const len = Math.hypot(dx, dz);
  return len > 1e-6 ? { x: dx / len, z: dz / len } : fallback;
}

/**
 * Camera position and target for one step. `fov` is the vertical field of
 * view in radians; `fallback` is the horizontal direction used when the
 * element sits at the building centre (the current view direction).
 */
export function followView(kind: MontageKind, element: Box, building: Box, fov: number, fallback = { x: Math.SQRT1_2, z: Math.SQRT1_2 }): { position: Vec3; target: Vec3 } {
  const target = center(element);
  const h = outward(element, building, kind, fallback);
  const elevation = kind === 'exterior' ? ELEVATION.exterior : kind === 'interior' || kind === 'party' ? ELEVATION.interior : ELEVATION.other;
  const dir = { x: h.x * Math.cos(elevation), y: Math.sin(elevation), z: h.z * Math.cos(elevation) };
  const radius = Math.max(MIN_RADIUS, Math.hypot(element.max.x - element.min.x, element.max.y - element.min.y, element.max.z - element.min.z) / 2);
  const distance = (radius / Math.sin(fov / 2)) * PADDING;
  return {
    position: { x: target.x + dir.x * distance, y: target.y + dir.y * distance, z: target.z + dir.z * distance },
    target,
  };
}
