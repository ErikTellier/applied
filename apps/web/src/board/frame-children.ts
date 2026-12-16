// Who each frame holds (docs/specs/layouts-without-limits.md, step 2): a brick says which frame it
// is in, so finding a frame's children asks an index. It is kept as the chunks reach and leave the
// GPU (their sparse list of parents) and as the live bricks change, so a layout or a frame dragged
// reads its children without looking at any other brick. Pure bookkeeping, by the live layer.
import type { BrickFields } from '@applied/contracts/change';
import { PLACING_HIDDEN, type ChunkParents } from '@applied/contracts/chunk';

/**
 * parentKeyOf
 *
 * Args:    parent: a brick's parent, as its fields hold it
 * Returns: the key that names the frame: `#id` for a saved one, the page's reference otherwise;
 *          undefined for none
 */
export function parentKeyOf(parent: BrickFields['parent']): string | undefined {
  if (parent === undefined || parent === null) {
    return undefined;
  }

  return typeof parent === 'number' ? `#${String(parent)}` : parent;
}

// Whether a brick's layout settings hold pins, read without their parsing: every child listed asks
const hasPins = (more: string): boolean => more.includes('pins:');

/**
 * FrameChildren
 *
 * Usage:  addChunk() and removeChunk() with a chunk's parents as it reaches and leaves the GPU;
 *         setLive() as a live brick changes; bakedIn() and liveIn() give a frame's children.
 */
export class FrameChildren {
  // A frame's baked children, by id, each with the number of loaded chunks that list it: a brick
  // moved to another chunk is in both until its old one is replaced
  private readonly baked = new Map<number, Map<number, number>>();
  private readonly live = new Map<string, Set<string>>();
  // The hidden bricks (docs/specs/layers-and-modes.md), counted and kept as the children are
  private readonly bakedHidden = new Map<number, number>();
  private readonly liveHidden = new Set<string>();
  // The bricks with pins (docs/specs/inspector-looks.md, item 18), only counted
  private bakedPinned = 0;
  private readonly livePinned = new Set<string>();
  /** Grows when a frame gains or loses a brick, or one is hidden or shown. */
  version = 0;

  /**
   * addChunk / removeChunk
   *
   * Args:    ids: a chunk's bricks; parents: those a frame holds, undefined for none
   */
  addChunk(ids: Uint32Array, parents: ChunkParents | undefined): void {
    this.count(ids, parents, 1);
  }

  removeChunk(ids: Uint32Array, parents: ChunkParents | undefined): void {
    this.count(ids, parents, -1);
  }

  private count(ids: Uint32Array, parents: ChunkParents | undefined, by: number): void {
    this.version += parents ? 1 : 0;

    for (let n = 0; n < (parents?.index.length ?? 0); n += 1) {
      const frame = parents?.id[n] ?? 0;
      const child = ids[parents?.index[n] ?? 0] ?? 0;

      if (((parents?.placing[n] ?? 0) & PLACING_HIDDEN) !== 0) {
        const left = (this.bakedHidden.get(child) ?? 0) + by;

        if (left > 0) {
          this.bakedHidden.set(child, left);
        } else {
          this.bakedHidden.delete(child);
        }
      }

      const more = parents?.more[n] ?? '';
      this.bakedPinned += more !== '' && hasPins(more) ? by : 0;

      // Listed for something else, in no frame itself
      if (frame === 0) {
        continue;
      }

      let children = this.baked.get(frame);

      if (!children) {
        children = new Map();
        this.baked.set(frame, children);
      }

      const left = (children.get(child) ?? 0) + by;

      if (left > 0) {
        children.set(child, left);
      } else {
        children.delete(child);

        if (children.size === 0) {
          this.baked.delete(frame);
        }
      }
    }
  }

  /**
   * setLive
   *
   * Args:    key: a live brick's; was, now: its parent before and after, undefined for none
   */
  setLive(key: string, was: BrickFields['parent'], now: BrickFields['parent']): void {
    if (was === now) {
      return;
    }

    this.version += 1;
    const left = parentKeyOf(was);
    const joined = parentKeyOf(now);

    if (left !== undefined) {
      const children = this.live.get(left);
      children?.delete(key);

      if (children?.size === 0) {
        this.live.delete(left);
      }
    }

    if (joined !== undefined) {
      const children = this.live.get(joined);

      if (children) {
        children.add(key);
      } else {
        this.live.set(joined, new Set([key]));
      }
    }
  }

  /**
   * hideLive
   *
   * Args:    key: a live brick's; hidden: whether it is hidden now
   */
  hideLive(key: string, hidden: boolean): void {
    if (this.liveHidden.has(key) !== hidden) {
      this.version += 1;

      if (hidden) {
        this.liveHidden.add(key);
      } else {
        this.liveHidden.delete(key);
      }
    }
  }

  /**
   * pinLive
   *
   * Args:    key: a live brick's; more: its layout's settings now, undefined for none
   */
  pinLive(key: string, more: string | undefined): void {
    if (more !== undefined && hasPins(more)) {
      this.livePinned.add(key);
    } else {
      this.livePinned.delete(key);
    }
  }

  /** Whether any brick the page holds has pins: the layouts ask it of every batch. */
  get anyPinned(): boolean {
    return this.bakedPinned > 0 || this.livePinned.size > 0;
  }

  /** The hidden bricks: their ids as baked, the live ones among them too, and the live ones' keys. */
  get hiddenIds(): Iterable<number> {
    return this.bakedHidden.keys();
  }

  get hiddenKeys(): Iterable<string> {
    return this.liveHidden;
  }

  /** The ids of a saved frame's children as baked, the live ones among them too. */
  bakedIn(frame: number): Iterable<number> {
    return this.baked.get(frame)?.keys() ?? [];
  }

  /** The keys of the live bricks that name their frame by this key. */
  liveIn(frame: string): Iterable<string> {
    return this.live.get(frame) ?? [];
  }
}
