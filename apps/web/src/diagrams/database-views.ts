// One database model on several pages (docs/specs/database-model-pages.md): what the front works
// out from the model the API answers, apart from PixiJS and the engine so it is unit tested. An
// object's copies share the key written right after `"v"` in their definition; the server keeps
// them equal, the front reads the model to offer what a view lacks, to place it, to point at what
// is elsewhere, and to delete an object from every page.
import type { BrickFields } from '@applied/contracts/change';
import type { Model, ModelObject, ModelPage } from '../api/models.js';
import { arrangedTables } from './database-edits.js';
import { readRelation, readTable } from './database-model.js';

// A definition's key, right after its version (`{"v":1,"key":12,...`)
const KEY_PATTERN = /^\{"v":\d+,"key":(\d+)/;
const KEY_FIELD = /^(\{"v":\d+),"key":\d+/;

/**
 * keyOfText
 *
 * Args:    text: a brick's or an arrow's text
 * Returns: the key of its model object, or undefined when it has none (not a definition, or not
 *          keyed yet)
 */
export function keyOfText(text: string): number | undefined {
  const found = KEY_PATTERN.exec(text);
  return found?.[1] === undefined ? undefined : Number(found[1]);
}

/**
 * withoutKey
 *
 * Args:    text: a brick's or an arrow's text
 * Returns: the same text without its model key, whatever else it holds
 * Purpose: a paste or a duplicate makes new objects (item 16), never copies of the model's: the
 *          server gives them keys of their own. Generic over the whole text, so the fields
 *          other definitions add keep.
 */
export function withoutKey(text: string): string {
  return text.replace(KEY_FIELD, '$1');
}

/**
 * isView
 *
 * Args:    model: a model, or undefined; page: a page's id
 * Returns: whether the page is a view of the model (not its main page)
 */
export function isView(model: Model | undefined, page: number): boolean {
  return model !== undefined && model.id !== page && model.pages.some((one) => one.id === page);
}

/**
 * copyOn
 *
 * Args:    model; key: an object's or a relation's; page: a page's id
 * Returns: the id of its copy on that page, or undefined when it is not there
 */
export function copyOn(model: Model, key: number, page: number): number | undefined {
  const entry =
    model.objects.find((object) => object.key === key) ??
    model.relations.find((relation) => relation.key === key);

  return entry?.copies.find((copy) => copy.page === page)?.id;
}

/**
 * pagesOf
 *
 * Args:    model; key: an object's
 * Returns: the pages it is on, the main page first, in the model's order
 */
export function pagesOf(model: Model, key: number): ModelPage[] {
  const object = model.objects.find((one) => one.key === key);

  if (!object) {
    return [];
  }

  return model.pages.filter((page) => object.copies.some((copy) => copy.page === page.id));
}

/**
 * missingObjects
 *
 * Args:    model; page: a page's id
 * Returns: the objects not on the page, by name (the picker's list, item 8)
 */
export function missingObjects(model: Model, page: number): ModelObject[] {
  return model.objects
    .filter((object) => !object.copies.some((copy) => copy.page === page))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * relatedKeys
 *
 * Args:    model; keys: objects'
 * Returns: the objects one relation away from them (those they refer to and those referring to
 *          them), not among them, in the model's order (Add related tables, item 9)
 */
export function relatedKeys(model: Model, keys: readonly number[]): number[] {
  const given = new Set(keys);
  const found = new Set<number>();

  for (const relation of model.relations) {
    if (relation.from === null || relation.to === null) {
      continue;
    }

    if (given.has(relation.from) && !given.has(relation.to)) {
      found.add(relation.to);
    }

    if (given.has(relation.to) && !given.has(relation.from)) {
      found.add(relation.from);
    }
  }

  return model.objects.map((object) => object.key).filter((key) => found.has(key));
}

/**
 * ModelHint
 *
 * Usage:  a pill beside a column's row of a table on a page (item 10): `→ customers` on the
 * referring side, `← invoices` (or `← 3`) on the referenced one; `brick` is the table's id on the
 * page, `column` the column's id in its definition, `others` the keys of the tables elsewhere.
 */
export interface ModelHint {
  brick: number;
  column: number;
  outgoing: boolean;
  others: number[];
  label: string;
}

/**
 * hintsOf
 *
 * Args:    model; page: a page's id
 * Returns: a hint per column and direction whose relations have their other table off the page
 */
export function hintsOf(model: Model, page: number): ModelHint[] {
  const names = new Map(model.objects.map((object) => [object.key, object.name]));
  const here = new Map<number, number>();

  for (const object of model.objects) {
    const copy = object.copies.find((one) => one.page === page);

    if (copy) {
      here.set(object.key, copy.id);
    }
  }

  const hints = new Map<string, ModelHint>();

  for (const relation of model.relations) {
    if (relation.from === null || relation.to === null) {
      continue;
    }

    const from = here.get(relation.from);
    const to = here.get(relation.to);

    if ((from === undefined) === (to === undefined)) {
      continue;
    }

    const definition = readRelation(relation.text);
    const outgoing = from !== undefined;
    const brick = from ?? to ?? 0;
    const column = outgoing ? definition.from : definition.to;
    const other = outgoing ? relation.to : relation.from;
    const id = `${String(brick)}:${String(column)}:${outgoing ? '>' : '<'}`;
    const hint = hints.get(id) ?? { brick, column, outgoing, others: [], label: '' };

    if (!hint.others.includes(other)) {
      hint.others.push(other);
    }

    hints.set(id, hint);
  }

  return [...hints.values()].map((hint) => ({
    ...hint,
    label: hint.outgoing
      ? `→ ${hint.others.map((key) => names.get(key) ?? '').join(', ')}`
      : hint.others.length === 1
        ? `← ${names.get(hint.others[0] ?? 0) ?? ''}`
        : `← ${String(hint.others.length)}`,
  }));
}

/**
 * placedCopies
 *
 * Args:    model; keys: the objects to place; at: the board point their whole is centred on
 * Returns: each object's top left corner, by key: laid out among themselves in layers by their
 *          relations, as Arrange does (item 8)
 */
export function placedCopies(
  model: Model,
  keys: readonly number[],
  at: { x: number; y: number },
): Map<number, { x: number; y: number }> {
  const objects = keys
    .map((key) => model.objects.find((object) => object.key === key))
    .filter((object): object is ModelObject => object !== undefined);
  const index = new Map(objects.map((object, i) => [object.key, i]));
  const tables = objects.map((object) => ({
    key: String(object.key),
    fields: { x: 0, y: 0, width: object.width, height: object.height } as BrickFields,
  }));
  const links: { from: number; to: number }[] = [];

  for (const relation of model.relations) {
    const from = relation.from === null ? undefined : index.get(relation.from);
    const to = relation.to === null ? undefined : index.get(relation.to);

    if (from !== undefined && to !== undefined && from !== to) {
      // From the table a relation ends on (the referenced one) to the one it starts from
      links.push({ from: to, to: from });
    }
  }

  const corners = arrangedTables(tables, links);
  let right = 0;
  let bottom = 0;

  for (const object of objects) {
    const corner = corners.get(String(object.key)) ?? { x: 0, y: 0 };
    right = Math.max(right, corner.x + object.width);
    bottom = Math.max(bottom, corner.y + object.height);
  }

  const placed = new Map<number, { x: number; y: number }>();

  for (const object of objects) {
    const corner = corners.get(String(object.key)) ?? { x: 0, y: 0 };
    placed.set(object.key, {
      x: Math.round(at.x - right / 2 + corner.x),
      y: Math.round(at.y - bottom / 2 + corner.y),
    });
  }

  return placed;
}

/**
 * columnCount
 *
 * Args:    object: a model's
 * Returns: its columns' count for a table, undefined for another object (the picker's line)
 */
export function columnCount(object: ModelObject): number | undefined {
  return readTable(object.text)?.columns.length;
}
