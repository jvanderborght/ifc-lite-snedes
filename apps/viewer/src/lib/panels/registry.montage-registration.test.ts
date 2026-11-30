/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Registration witness for the Assembly panel (assembly animation from the
 * element numbers, fork feature): one side panel, appended last so the frozen
 * Alt+N order is untouched.
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { WORKSPACE_PANELS } from './registry.js';

describe('WORKSPACE_PANELS — assembly panel registration', () => {
  it('registers the montage panel in the side pane', () => {
    const entry = WORKSPACE_PANELS.find((p) => p.id === 'montage');
    assert.notEqual(entry, undefined, "WORKSPACE_PANELS is missing the 'montage' panel definition");
    assert.equal(entry?.titleKey, 'montage.title');
    assert.equal(entry?.region, 'side');
  });

  it('is appended last', () => {
    assert.equal(WORKSPACE_PANELS[WORKSPACE_PANELS.length - 1].id, 'montage');
  });
});
