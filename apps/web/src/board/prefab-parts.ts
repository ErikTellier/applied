// The prefabs on the page (docs/specs/variables-and-prefabs.md, steps 3 and 4): the links of the
// page's copies (each brick of a copy, the original's brick it follows, its copy's frame and the
// fields changed in it) and its originals, read from the server whenever the prefabs' revision
// moves. The server carries an original's change to every copy (prefabs.rs); the page shows its own
// copies following at once, the next frame, by working out the same thing on what it holds
// (`followed`), which the server's answer then confirms. The links of the bricks the page creates
// as parts of a copy (a copy placed, duplicated, pasted, made again by an undo) wait here until
// their batch is sent. Pure: the editor applies what it gives.
import type { BrickFields } from '@applied/contracts/change';
import type { PageParts } from '../api/prefabs.js';

/**
 * PART_FIELDS
 *
 * The fields a copy may change, one bit each, as the server numbers them (prefabs.rs, FIELDS):
 * "place" is a brick's place from its copy's corner, "size" its width and height. The last two are its
 * links in Play, which are no fields of the brick: the server alone carries and compares them.
 */
export const PART_FIELDS = [
  'place',
  'size',
  'fill',
  'color',
  'border',
  'strokeColor',
  'dashed',
  'text',
  'textSize',
  'align',
  'font',
  'lineHeight',
  'shape',
  'handSized',
  'points',
  'angle',
  'image',
  'inside',
  'layout',
  'look',
  'shadow',
  'sizing',
  'absolute',
  'clip',
  'styleMore',
  'hidden',
  'name',
  'pressLink',
  'hoverLink',
  'definition',
] as const;

export type PartField = (typeof PART_FIELDS)[number];

// The brick's fields each of PART_FIELDS covers ("place" apart)
const FIELD_KEYS: Record<Exclude<PartField, 'place'>, readonly (keyof BrickFields)[]> = {
  size: ['width', 'height'],
  fill: ['fill'],
  color: ['color'],
  border: ['border', 'borderWidth'],
  strokeColor: ['strokeColor'],
  dashed: ['dashed', 'dotted'],
  text: ['text', 'rich'],
  textSize: ['textSize', 'textPx'],
  align: ['align'],
  font: ['font'],
  lineHeight: ['lineHeight'],
  shape: ['shape'],
  handSized: ['handSized'],
  points: ['points'],
  angle: ['angle'],
  image: ['image', 'imageFit'],
  inside: ['inside', 'insideScale'],
  layout: ['layout', 'layoutMore'],
  look: ['look'],
  shadow: ['shadow'],
  sizing: ['sizing'],
  absolute: ['absolute'],
  clip: ['clip'],
  styleMore: ['styleMore'],
  hidden: ['hidden'],
  name: ['name'],
  pressLink: [],
  hoverLink: [],
  definition: ['definition'],
};

// The value a field has when a brick leaves it out
const ABSENT: Partial<Record<keyof BrickFields, unknown>> = {
  inside: 0,
  insideScale: 1,
  layout: 0,
  look: 0,
  rich: false,
  borderWidth: 0,
  textPx: 0,
  font: 0,
  lineHeight: 0,
  shadow: 0,
  sizing: 0,
  imageFit: 0,
  dotted: false,
  strokeColor: null,
  absolute: false,
  clip: false,
  layoutMore: '',
  hidden: false,
  name: '',
  styleMore: '',
  definition: '',
};

const valueOf = (brick: BrickFields, key: keyof BrickFields): unknown => brick[key] ?? ABSENT[key];

// What a place or a size may differ by and still be the same, in board units
const SAME_PLACE = 0.01;

/**
 * fieldDiffers
 *
 * Args:    a, b: two bricks; field: one of PART_FIELDS but "place"
 * Returns: whether they differ in it
 */
function fieldDiffers(a: BrickFields, b: BrickFields, field: PartField): boolean {
  if (field === 'place') {
    return false;
  }

  if (field === 'size') {
    return Math.abs(a.width - b.width) > SAME_PLACE || Math.abs(a.height - b.height) > SAME_PLACE;
  }

  return FIELD_KEYS[field].some((key) => {
    const one = valueOf(a, key);
    const other = valueOf(b, key);
    return Array.isArray(one) || Array.isArray(other)
      ? JSON.stringify(one) !== JSON.stringify(other)
      : one !== other;
  });
}

/**
 * fieldsOfMask
 *
 * Args:    mask: fields, one bit each
 * Returns: their names
 */
export function fieldsOfMask(mask: number): PartField[] {
  return PART_FIELDS.filter((_, i) => (mask & (1 << i)) !== 0);
}

const bitOf = (field: PartField): number => 1 << PART_FIELDS.indexOf(field);

/**
 * followed
 *
 * Args:    copy: a brick of a copy as it is; source: the original's brick it follows, as it now
 *          is; mask: the fields changed in the copy; isRoot: whether it is the copy's frame;
 *          copyRoot, sourceRoot: the copy's frame and the original's
 * Returns: the brick as its original makes it: the original's values but for those changed in the
 *          copy and those always its own (its lock, order, groups and frame; the copy's place and
 *          name), as the server works it out (prefabs.rs, merged)
 */
export function followed(
  copy: BrickFields,
  source: BrickFields,
  mask: number,
  isRoot: boolean,
  copyRoot: BrickFields,
  sourceRoot: BrickFields,
): BrickFields {
  const want: BrickFields = { ...source };

  // The fields a source leaves out, the copy's own value of them cleared too
  for (const key of Object.keys(ABSENT) as (keyof BrickFields)[]) {
    if (source[key] === undefined && copy[key] !== undefined) {
      (want as unknown as Record<string, unknown>)[key] = ABSENT[key];
    }
  }

  if (isRoot) {
    want.x = copy.x;
    want.y = copy.y;
    want.name = copy.name ?? '';
  } else {
    want.x = copyRoot.x + (source.x - sourceRoot.x);
    want.y = copyRoot.y + (source.y - sourceRoot.y);
  }

  want.locked = copy.locked;
  want.order = copy.order;
  want.groups = copy.groups;

  if (copy.parent === undefined) {
    delete want.parent;
  } else {
    want.parent = copy.parent;
  }

  for (const field of fieldsOfMask(mask)) {
    if (field === 'place') {
      want.x = copy.x;
      want.y = copy.y;
      continue;
    }

    for (const key of FIELD_KEYS[field]) {
      (want as unknown as Record<string, unknown>)[key] = valueOf(copy, key);
    }
  }

  return want;
}

/**
 * touchedMask
 *
 * Args:    before, after: a brick of a copy before and after a change of the page; isRoot: whether
 *          it is the copy's frame; rootBefore, rootAfter: the copy's frame then
 * Returns: the fields the change touched, one bit each: those the page marks as changed in the copy
 *          until the server's marks come
 */
export function touchedMask(
  before: BrickFields,
  after: BrickFields,
  isRoot: boolean,
  rootBefore: BrickFields,
  rootAfter: BrickFields,
): number {
  let mask = 0;

  for (const field of PART_FIELDS) {
    if (field === 'place') {
      const moved =
        Math.abs(after.x - rootAfter.x - (before.x - rootBefore.x)) > SAME_PLACE ||
        Math.abs(after.y - rootAfter.y - (before.y - rootBefore.y)) > SAME_PLACE;

      if (!isRoot && moved) {
        mask |= bitOf('place');
      }
    } else if (!(isRoot && field === 'name') && fieldDiffers(before, after, field)) {
      mask |= bitOf(field);
    }
  }

  return mask;
}

/**
 * PartLink
 *
 * Usage:  a brick of a copy: the original's brick it follows, its copy's frame, its marks.
 */
export interface PartLink {
  source: number;
  root: number;
  changed: number;
}

/**
 * PrefabParts
 *
 * Usage:  the page's copies and originals, by brick id; the parts created and not sent yet, by
 * reference. `load` takes the server's list; the links of the bricks it no longer lists are kept
 * aside, so that an undo making a deleted copy again makes it a copy.
 */
export class PrefabParts {
  /** The prefabs' revision of the list last read, -1 before any. */
  rev = -1;
  private parts = new Map<number, PartLink>();
  private gone = new Map<number, PartLink>();
  private originals = new Map<number, number>();
  private bySource = new Map<number, number[]>();
  private pending = new Map<string, number>();
  // The parts created here and saved, by their ids, until the server's next list has them
  private readonly fresh = new Map<number, number>();
  private linked = new Map<string, number>();
  // The prefabs' names by their originals' frames, on any page (PrefabActions gives them)
  private names = new Map<number, string>();

  /** Whether the page holds a copy or an original. */
  get any(): boolean {
    return this.parts.size + this.originals.size > 0;
  }

  /** How many copies' bricks the page holds. */
  get size(): number {
    return this.parts.size;
  }

  /**
   * load
   *
   * Args:    page: the server's list for the page
   * Purpose: the links held now; those dropped kept aside
   */
  load(page: PageParts): void {
    const next = new Map<number, PartLink>();

    for (const [brick, source, root, changed] of page.parts) {
      next.set(brick, { source, root, changed });
    }

    for (const [brick, link] of this.parts) {
      if (!next.has(brick)) {
        this.gone.set(brick, link);
      }
    }

    // A part saved that the list does not have: deleted since, or in the next list
    for (const [brick, source] of this.fresh) {
      if (!next.has(brick)) {
        this.gone.set(brick, { source, root: 0, changed: 0 });
      }
    }

    this.fresh.clear();
    this.parts = next;
    this.originals = new Map(page.originals);
    this.rev = page.rev;
    this.index();
  }

  // The copies' bricks by the original's brick they follow
  private index(): void {
    this.bySource.clear();

    for (const [brick, link] of this.parts) {
      const list = this.bySource.get(link.source);

      if (list) {
        list.push(brick);
      } else {
        this.bySource.set(link.source, [brick]);
      }
    }
  }

  /** A brick's link, if it is a brick of a copy. */
  linkOf(id: number): PartLink | undefined {
    return this.parts.get(id);
  }

  /** A brick's link, as it was before it was deleted. */
  formerLinkOf(id: number): PartLink | undefined {
    return this.parts.get(id) ?? this.gone.get(id);
  }

  /** The prefab of an original's frame. */
  prefabOf(id: number): number | undefined {
    return this.originals.get(id);
  }

  /** Whether a brick is the frame of a copy. */
  isCopyRoot(id: number): boolean {
    return this.parts.get(id)?.root === id;
  }

  /** The copies' bricks that follow an original's brick. */
  copiesOf(source: number): readonly number[] {
    return this.bySource.get(source) ?? [];
  }

  /** Whether some copy on the page follows the brick. */
  followedBy(source: number): boolean {
    return this.bySource.has(source);
  }

  /** The prefabs' names, by their variants' originals' frames. */
  name(names: Map<number, string>): void {
    this.names = names;
  }

  /** The name of the prefab an original's frame is of, undefined before it is known. */
  nameOf(original: number): string | undefined {
    return this.names.get(original);
  }

  /**
   * mark
   *
   * Args:    id: a brick of a copy; mask: the fields a change of the page touched
   * Purpose: marked as changed in the copy, at once, until the server's marks come
   */
  mark(id: number, mask: number): void {
    const link = this.parts.get(id);

    if (link && mask !== 0) {
      link.changed |= mask;
    }
  }

  /**
   * expect
   *
   * Args:    reference: a brick created as a part of a copy; source: the original's brick it follows;
   *          from: the brick it was copied from, whose links it takes, none for its original's
   * Purpose: kept until it is sent
   */
  expect(reference: string, source: number, from?: number): void {
    this.pending.set(reference, source);

    if (from !== undefined && from !== source) {
      this.linked.set(reference, from);
    }
  }

  /** Any brick created that takes another's links: one an undo makes again, until it is sent. */
  expectLinks(reference: string, from: number): void {
    this.linked.set(reference, from);
  }

  /** The brick whose links a brick created takes, undefined for none. */
  linksOf(reference: string): number | undefined {
    return this.linked.get(reference);
  }

  /** The original's brick a brick created follows, undefined for any other. */
  pendingOf(reference: string): number | undefined {
    return this.pending.get(reference);
  }

  /** A brick created and saved under an id: known by it until the server's list has its link. */
  sent(reference: string, id: number): void {
    const source = this.pending.get(reference);

    if (source !== undefined) {
      this.pending.delete(reference);
      this.fresh.set(id, source);
    }

    this.linked.delete(reference);
  }

  /**
   * sourceOf
   *
   * Args:    key: a brick's key on the page; id: its saved id, if it has one
   * Returns: the original's brick it follows, whether the server listed it yet or not; undefined
   *          for a brick that is no part of a copy
   */
  sourceOf(key: string, id: number | undefined): number | undefined {
    const saved = id === undefined ? undefined : (this.parts.get(id)?.source ?? this.fresh.get(id));
    return saved ?? this.pending.get(key);
  }
}

/**
 * copySources
 *
 * Args:    keys: the bricks a duplicate or a copy takes, in their order; idOf: a key's saved id;
 *          frameOf: the frame a brick is in; parts: the page's
 * Returns: for each brick that becomes a part of a copy, the original's brick it follows: a brick
 *          of a copy follows what it followed; a brick of an original whose frame is taken too
 *          follows that brick itself (duplicating an original gives a copy)
 */
export function copySources(
  keys: readonly string[],
  idOf: (key: string) => number | undefined,
  frameOf: (key: string) => string | undefined,
  parts: PrefabParts,
): Map<string, number> {
  const taken = new Set(keys);
  const sources = new Map<string, number>();

  for (const key of keys) {
    const id = idOf(key);

    // Within an original taken whole: the original's brick itself
    let at: string | undefined = key;
    let original = false;

    for (let depth = 0; at !== undefined && depth < 64; depth += 1) {
      const atId = idOf(at);

      if (atId !== undefined && parts.prefabOf(atId) !== undefined && taken.has(at)) {
        original = true;
        break;
      }

      at = frameOf(at);
    }

    // A brick of an original not saved yet has no id to follow: copied as an ordinary one
    const source = original ? id : parts.sourceOf(key, id);

    if (source !== undefined) {
      sources.set(key, source);
    }
  }

  return sources;
}

/**
 * lockedContent
 *
 * Args:    keys: bricks a change takes; idOf: a key's saved id; parts: the page's
 * Returns: the bricks that are within a copy (not its frame) whose frame is not among the keys:
 *          a copy's contents are its original's, added to, removed or reordered there alone
 */
export function lockedContent(
  keys: Iterable<string>,
  idOf: (key: string) => number | undefined,
  parts: PrefabParts,
): string[] {
  const all = [...keys];
  const roots = new Set(all.flatMap((key) => idOf(key) ?? []));

  return all.filter((key) => {
    const id = idOf(key);
    const link = id === undefined ? undefined : parts.linkOf(id);
    return link !== undefined && link.root !== id && !roots.has(link.root);
  });
}
