/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

import type { TranslationValue } from '../types';

/** Assembly animation: panel and playback bar (`components/viewer/montage/`, `lib/montage/`). */
export const montageEn = {
  'montage.title': 'Assembly',
  'montage.close': 'Close',
  'montage.intro': 'Plays the assembly order of walls, floors and roofs step by step. The order comes from the element number (00E05: storey 00, type E, fifth element), or from Additional information › Information when the draughtsman set another order there.',
  'montage.summary': { one: '{count} step.', other: '{count} steps.' },
  'montage.sourceCode': 'Order taken from the element numbers.',
  'montage.sourceInformation': 'Order partly taken from Information or Description.',
  'montage.noSteps': 'No numbered walls, floors or roofs in this model.',
  'montage.showUnnumbered': { one: 'Show the element without a number from the start ({count}, e.g. anchors)', other: 'Show the elements without a number from the start ({count}, e.g. anchors)' },
  'montage.previousGrey': 'Earlier steps in grey',
  'montage.excluded': 'Never shown (for information only): {names}',
  'montage.stepList': 'Assembly steps',
  'montage.stepStart': 'Start: anchors and foundation',
  'montage.stepLabel': 'MV {mv} · {elements}',
  'montage.stepCounter': '{step} / {total}',
  'montage.mv': 'MV {mv}',
  'montage.begin': 'Begin',
  'montage.stepBack': 'Step back',
  'montage.play': 'Play',
  'montage.pause': 'Pause',
  'montage.step': 'Step',
  'montage.end': 'End',
  'montage.timeline': 'Timeline',
  'montage.speed': 'Speed',
  'montage.followCamera': 'Follow',
  'montage.followCameraTitle': 'Turn the camera to the element of each step',
  'montage.record': 'Record',
  'montage.recording': 'Recording…',
  'montage.recordTitle': 'Record the animation from the start as a WebM video',
  'montage.recordStop': 'Stop recording and save the video',
  'montage.recordUnsupported': 'This browser cannot record video',
  'montage.videoFileName': 'assembly',
  'montage.kind.exterior': 'Exterior wall',
  'montage.kind.interior': 'Interior wall',
  'montage.kind.party': 'Party wall',
  'montage.kind.beam': 'Beam (A-number)',
  'montage.kind.floor': 'Floor',
  'montage.kind.roof': 'Roof',
  'montage.kind.loose': 'Loose delivery',
} as const satisfies Record<string, TranslationValue>;
