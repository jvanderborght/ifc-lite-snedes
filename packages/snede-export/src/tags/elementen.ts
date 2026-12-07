/* This Source Code Form is subject to the terms of the Mozilla Public
 * License, v. 2.0. If a copy of the MPL was not distributed with this
 * file, You can obtain one at https://mozilla.org/MPL/2.0/. */

/**
 * Which element (wall, floor, roof) every drawn part belongs to, and the tag
 * text of that element. Timber-frame exports (hsbCAD) give the element itself
 * no body: its beams and sheets hang under it through `IfcRelAggregates`, so
 * the section lines carry the part ids, never the element id.
 */

import { RelationshipType } from '@ifc-lite/data';
import { STANDAARD_SJABLOON, vulSjabloon } from './sjabloon.js';

type Psets = ReadonlyArray<{ name: string; properties: ReadonlyArray<{ name: string; value: unknown }> }>;

/** The slice of an `IfcDataStore` this module reads. */
export interface TagStore {
  entities: {
    getName(id: number): string;
    getDescription(id: number): string;
    getTypeName(id: number): string;
    /** IfcObject.ObjectType; optional (older stores). */
    getObjectType?(id: number): string;
  };
  entityIndex: { byType: { get(key: string): number[] | undefined } };
  relationships: {
    getRelated(id: number, relType: RelationshipType, direction: 'forward' | 'inverse'): number[];
  };
  getProperties(id: number): Psets;
  /** Lazy raw entity; the columnar table leaves `Description` empty for most products. */
  getEntity?(id: number): { attributes: ReadonlyArray<unknown> } | null;
}

/** IfcRoot.Description (attribute 3): from the entity table, else from the raw entity. */
function beschrijving(store: TagStore, id: number): string {
  const uitTabel = store.entities.getDescription(id);
  if (uitTabel) return uitTabel;
  const ruw = store.getEntity?.(id)?.attributes[3];
  return typeof ruw === 'string' ? ruw : '';
}

export interface TagElement {
  elementId: number;
  naam: string;
  tekst: string;
  /** Floor or roof: the tag stays horizontal. Walls follow their direction. */
  vlak: boolean;
}

export interface TagElementOpties {
  /** STEP type names (UPPERCASE) that get tags. */
  typen?: string[];
  sjabloon?: string;
}

export const STANDAARD_TAGTYPEN = ['IFCWALL', 'IFCWALLSTANDARDCASE', 'IFCWALLELEMENTEDCASE', 'IFCSLAB', 'IFCROOF'];
const VLAKTYPEN = new Set(['IFCSLAB', 'IFCROOF']);
/**
 * Exports that put every element in an `IfcElementAssembly` (e.g. Vertex BD: ObjectType
 * WALLELEMENT / FLOORELEMENT) mark floors and roofs only through ObjectType.
 */
const VLAK_OBJECTTYPE = /FLOOR|ROOF|SLAB/i;

function isVlak(store: TagStore, id: number): boolean {
  if (VLAKTYPEN.has(store.entities.getTypeName(id).toUpperCase())) return true;
  return VLAK_OBJECTTYPE.test(store.entities.getObjectType?.(id) ?? '');
}

export function propertyWaarde(psets: Psets, pset: string, eigenschap: string): string {
  for (const p of psets) {
    if (p.name !== pset) continue;
    for (const e of p.properties) {
      if (e.name !== eigenschap || e.value === null || e.value === undefined) continue;
      const s = String(e.value).trim();
      if (s) return s;
    }
  }
  return '';
}

/**
 * Part id -> element it belongs to. The element itself is included (a wall
 * with its own body). Nested elements keep their own tag: a part belongs to
 * the nearest element above it. Elements without a name get no tag.
 */
export function tagElementen(store: TagStore, opties: TagElementOpties = {}): Map<number, TagElement> {
  const sjabloon = opties.sjabloon ?? STANDAARD_SJABLOON;
  const uit = new Map<number, TagElement>();
  const elementIds = new Set<number>();
  for (const type of opties.typen ?? STANDAARD_TAGTYPEN) {
    for (const id of store.entityIndex.byType.get(type) ?? []) elementIds.add(id);
  }
  for (const elementId of elementIds) {
    const naam = store.entities.getName(elementId).trim();
    if (!naam) continue;
    const psets = store.getProperties(elementId);
    const tekst = vulSjabloon(sjabloon, (veld) => {
      if (veld === 'Name') return naam;
      if (veld === 'Description') return beschrijving(store, elementId);
      const punt = veld.lastIndexOf('.');
      return punt < 0 ? '' : propertyWaarde(psets, veld.slice(0, punt), veld.slice(punt + 1));
    });
    const element: TagElement = { elementId, naam, tekst, vlak: isVlak(store, elementId) };
    const stapel = [elementId];
    const gezien = new Set(stapel);
    while (stapel.length) {
      const id = stapel.pop() as number;
      if (!uit.has(id) || id === elementId) uit.set(id, element);
      for (const kind of store.relationships.getRelated(id, RelationshipType.Aggregates, 'forward')) {
        if (gezien.has(kind) || elementIds.has(kind)) continue;
        gezien.add(kind);
        stapel.push(kind);
      }
    }
  }
  return uit;
}
