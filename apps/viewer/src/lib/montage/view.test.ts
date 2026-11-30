/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MIN_RADIUS, followView, unionBoxes, type Box } from './view.js';

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({ min: { x: x0, y: y0, z: z0 }, max: { x: x1, y: y1, z: z1 } });
// A 10 × 8 m house, 3 m high, centred on the origin (Y up).
const house = box(-5, 0, -4, 5, 3, 4);
const fov = Math.PI / 4;

describe('followView', () => {
  it('looks at an exterior wall square from outside, a little from above', () => {
    // East wall: thin along x, at x = +5.
    const v = followView('exterior', box(4.8, 0, -4, 5, 3, 4), house, fov);
    assert.ok(v.position.x > 10, 'camera east of the wall');
    assert.ok(Math.abs(v.position.z - v.target.z) < 1e-9, 'square to the wall');
    const elevation = Math.atan2(v.position.y - v.target.y, v.position.x - v.target.x);
    assert.ok(Math.abs(elevation - (20 * Math.PI) / 180) < 1e-9);
  });

  it('looks at a south wall from the south', () => {
    const v = followView('exterior', box(-5, 0, -4, 5, 3, -3.8), house, fov);
    assert.ok(v.position.z < -8);
    assert.ok(Math.abs(v.position.x - v.target.x) < 1e-9);
  });

  it('looks steeply down onto an interior wall', () => {
    const v = followView('interior', box(1, 0, -4, 1.1, 3, 0), house, fov);
    const dy = v.position.y - v.target.y;
    const dh = Math.hypot(v.position.x - v.target.x, v.position.z - v.target.z);
    assert.ok(Math.abs(Math.atan2(dy, dh) - Math.PI / 3) < 1e-9);
    assert.ok(v.position.x > v.target.x, 'from the outer (east) side of the wall');
  });

  it('frames a small element with some surroundings', () => {
    const v = followView('roof', box(0, 3, 0, 0.1, 3.1, 0.1), house, fov);
    const d = Math.hypot(v.position.x - v.target.x, v.position.y - v.target.y, v.position.z - v.target.z);
    assert.ok(d > MIN_RADIUS / Math.sin(fov / 2));
  });

  it('uses the fallback direction for an element at the building centre', () => {
    const v = followView('floor', box(-1, 0, -1, 1, 0.2, 1), house, fov, { x: -1, z: 0 });
    assert.ok(v.position.x < v.target.x);
  });
});

describe('unionBoxes', () => {
  it('unites boxes and skips missing ones', () => {
    assert.deepEqual(unionBoxes([box(0, 0, 0, 1, 1, 1), null, box(-1, 2, 0, 0, 3, 5)]), box(-1, 0, 0, 1, 3, 5));
    assert.equal(unionBoxes([]), null);
  });
});
