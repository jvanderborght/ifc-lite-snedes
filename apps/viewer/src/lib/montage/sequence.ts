/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Assembly order of a timber-frame model: which element goes up at which
 * step, read from the element number.
 *
 * Element numbers follow "storey + type letter(s) + assembly number", as in
 * `00E05` (storey 00, exterior wall, fifth to be placed) or `G01_01F12`. When
 * the draughtsman wants another order than the number, the assembly number goes
 * in `Additional information.Information` (hsbCAD subtype); a floor or roof
 * export may carry it in its Description instead. Information wins, then
 * Description, then the number in the element code.
 *
 * Timber-frame exports give the element itself no body: its beams and sheets
 * hang under it through `IfcRelAggregates`, so each step lists the parts too.
 *
 * Pure: reads only the store slice below, so it runs the same over a parsed
 * store in a test.
 */

import { RelationshipType } from '@ifc-lite/data';

type Psets = ReadonlyArray<{ name: string; properties: ReadonlyArray<{ name: string; value: unknown }> }>;

/** The slice of an `IfcDataStore` this module reads. */
export interface MontageStore {
  entities: {
    getName(id: number): string;
    getDescription(id: number): string;
  };
  entityIndex: { byType: { get(key: string): number[] | undefined } };
  relationships: {
    getRelated(id: number, relType: RelationshipType, direction: 'forward' | 'inverse'): number[];
  };
  getProperties(id: number): Psets;
  /** Lazy raw entity; the columnar table leaves `Description` empty for most products. */
  getEntity?(id: number): { attributes: ReadonlyArray<unknown> } | null;
}

export type MontageKind = 'exterior' | 'interior' | 'party' | 'beam' | 'floor' | 'roof' | 'loose';
export const MONTAGE_KINDS: readonly MontageKind[] = ['exterior', 'interior', 'party', 'beam', 'floor', 'roof', 'loose'];

export type MvSource = 'information' | 'description' | 'code';

export interface MontageElement {
  id: number;
  name: string;
  kind: MontageKind;
  mv: number;
  mvSource: MvSource;
  /** The element and every part aggregated below it. */
  partIds: number[];
}

export interface MontageStep {
  mv: number;
  elements: MontageElement[];
}

export interface MontagePlan {
  /** Ascending by assembly number; elements sharing a number form one step. */
  steps: MontageStep[];
  /** Elements without an assembly number (anchors, ...): shown from the start. */
  unnumbered: { id: number; name: string; partIds: number[] }[];
  /** Elements marked for information only ("not delivered"): never shown. */
  excluded: { id: number; name: string; partIds: number[] }[];
}

export const ELEMENT_TYPES = ['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCWALLELEMENTEDCASE', 'IFCSLAB', 'IFCROOF', 'IFCELEMENTASSEMBLY'];

/** "15", "015", "MV 15", "MV: 15". */
const NUMBER_FIELD = /^\s*(?:MV\s*:?\s*)?(\d+)\s*$/i;
/** Optional building/type prefix with underscore, storey digits, letters, assembly number. */
const CODE = /^(?:[A-Za-z0-9]+_)?\d+([A-Za-z]+)(\d+)/;
const KIND_BY_LETTERS: Readonly<Record<string, MontageKind>> = {
  E: 'exterior', B: 'interior', I: 'interior', P: 'party', PE: 'party', A: 'beam', F: 'floor', FB: 'floor', R: 'roof',
};
/** hsbCAD level "60 Ter info - niet meeleveren" and the like. */
const INFO_ONLY = /ter info|niet meeleveren|leveren door/i;

function propertyValue(psets: Psets, pset: string, property: string): string {
  for (const set of psets) {
    if (set.name !== pset) continue;
    for (const p of set.properties) {
      if (p.name !== property || p.value === null || p.value === undefined) continue;
      const s = String(p.value).trim();
      if (s) return s;
    }
  }
  return '';
}

/** IfcRoot.Description (attribute 3): from the entity table, else from the raw entity. */
function description(store: MontageStore, id: number): string {
  const fromTable = store.entities.getDescription(id);
  if (fromTable) return fromTable;
  const raw = store.getEntity?.(id)?.attributes[3];
  return typeof raw === 'string' ? raw : '';
}

export function kindFromCode(name: string): MontageKind {
  const m = CODE.exec(name.trim());
  return m ? KIND_BY_LETTERS[m[1].toUpperCase()] ?? 'loose' : 'loose';
}

/** Assembly number and where it came from; null when the element has none. */
export function assemblyNumber(name: string, information: string, descriptionText: string): { mv: number; source: MvSource } | null {
  const info = NUMBER_FIELD.exec(information);
  if (info) return { mv: Number(info[1]), source: 'information' };
  const desc = NUMBER_FIELD.exec(descriptionText);
  if (desc) return { mv: Number(desc[1]), source: 'description' };
  const code = CODE.exec(name.trim());
  if (code) return { mv: Number(code[2]), source: 'code' };
  return null;
}

/**
 * What comes from one element: its aggregated descendants, the openings cut
 * into any of them (`IfcRelVoidsElement`) and the doors and windows filling
 * those openings (`IfcRelFillsElement`). hsbCAD exports a door or window
 * twice: once aggregated under the wall, once only in the storey but filling
 * the wall's opening; without the second path that copy stands from step 0.
 * Stops at nested elements (they get their own step).
 */
function partsOf(store: MontageStore, elementId: number, elementIds: ReadonlySet<number>): number[] {
  const out = [elementId];
  const stack = [elementId];
  const seen = new Set(stack);
  const related = (id: number): number[] => [
    ...store.relationships.getRelated(id, RelationshipType.Aggregates, 'forward'),
    ...store.relationships.getRelated(id, RelationshipType.VoidsElement, 'forward'),
    ...store.relationships.getRelated(id, RelationshipType.FillsElement, 'forward'),
  ];
  while (stack.length) {
    const id = stack.pop() as number;
    for (const child of related(id)) {
      if (seen.has(child) || elementIds.has(child)) continue;
      seen.add(child);
      out.push(child);
      stack.push(child);
    }
  }
  return out;
}

function isInfoOnly(name: string, psets: Psets): boolean {
  return INFO_ONLY.test(name) || INFO_ONLY.test(propertyValue(psets, 'Constraints', 'Level'));
}

export function planMontage(store: MontageStore, types: readonly string[] = ELEMENT_TYPES): MontagePlan {
  const elementIds = new Set<number>();
  for (const type of types) for (const id of store.entityIndex.byType.get(type) ?? []) elementIds.add(id);

  const byMv = new Map<number, MontageElement[]>();
  const unnumbered: MontagePlan['unnumbered'] = [];
  const excluded: MontagePlan['excluded'] = [];
  for (const id of elementIds) {
    // A wall inside another element (Revit stacked wall) goes up with its parent.
    if (store.relationships.getRelated(id, RelationshipType.Aggregates, 'inverse').some((p) => elementIds.has(p))) continue;
    const name = store.entities.getName(id).trim();
    const psets = store.getProperties(id);
    const partIds = partsOf(store, id, elementIds);
    // Empty placeholders (hsbCAD multiwall: nameless walls without parts) are no assembly step.
    if (!name && partIds.length === 1) continue;
    if (isInfoOnly(name, psets)) { excluded.push({ id, name, partIds }); continue; }
    const number = assemblyNumber(name, propertyValue(psets, 'Additional information', 'Information'), description(store, id));
    if (!number) { unnumbered.push({ id, name, partIds }); continue; }
    const element: MontageElement = { id, name, kind: kindFromCode(name), mv: number.mv, mvSource: number.source, partIds };
    const list = byMv.get(number.mv);
    if (list) list.push(element); else byMv.set(number.mv, [element]);
  }
  const steps = [...byMv.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([mv, elements]) => ({ mv, elements: elements.sort((a, b) => a.name.localeCompare(b.name)) }));
  return { steps, unnumbered, excluded };
}

/** Merge per-model plans into one sequence: equal assembly numbers share a step. */
export function mergePlans(plans: readonly MontagePlan[]): MontagePlan {
  const byMv = new Map<number, MontageElement[]>();
  for (const plan of plans) {
    for (const step of plan.steps) {
      const list = byMv.get(step.mv);
      if (list) list.push(...step.elements); else byMv.set(step.mv, [...step.elements]);
    }
  }
  return {
    steps: [...byMv.entries()].sort((a, b) => a[0] - b[0]).map(([mv, elements]) => ({ mv, elements })),
    unnumbered: plans.flatMap((p) => p.unnumbered),
    excluded: plans.flatMap((p) => p.excluded),
  };
}
