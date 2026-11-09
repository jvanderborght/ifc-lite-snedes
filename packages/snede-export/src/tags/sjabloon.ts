/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Tag text templates in the style of hsbCAD's format strings.
 *
 * - `@(Name)`, `@(Description)`: the element's own attributes;
 * - `@(Pset.Property)`: a property, e.g. `@(Additional information.Information)`;
 * - `@(a|b)`: the first of the fields that is not empty;
 * - `[ ... ]`: an optional part, left out when any field inside is empty.
 *
 * Example: `@(Name)[ / MV: @(Additional information.Information|Description)]`
 * gives "00E02 / MV: 02", or just "00E02" when neither field has a value.
 */

/** Reads one field by name; '' when absent. */
export type VeldLezer = (veld: string) => string;

export const STANDAARD_SJABLOON = '@(Name)[ / MV: @(Additional information.Information|Description)]';

const VELD = /@\(([^)]*)\)/g;

function vulDeel(deel: string, lees: VeldLezer): { tekst: string; leeg: boolean } {
  let leeg = false;
  const tekst = deel.replace(VELD, (_, velden: string) => {
    for (const veld of velden.split('|')) {
      const waarde = lees(veld.trim()).trim();
      if (waarde) return waarde;
    }
    leeg = true;
    return '';
  });
  return { tekst, leeg };
}

/** Fill a template; optional parts with an empty field disappear entirely. */
export function vulSjabloon(sjabloon: string, lees: VeldLezer): string {
  let uit = '';
  let rest = sjabloon;
  for (;;) {
    const open = rest.indexOf('[');
    const dicht = open < 0 ? -1 : rest.indexOf(']', open);
    if (open < 0 || dicht < 0) break;
    uit += vulDeel(rest.slice(0, open), lees).tekst;
    const optioneel = vulDeel(rest.slice(open + 1, dicht), lees);
    if (!optioneel.leeg) uit += optioneel.tekst;
    rest = rest.slice(dicht + 1);
  }
  return (uit + vulDeel(rest, lees).tekst).trim();
}
