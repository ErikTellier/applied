// The pictures' textures, kept within a memory budget (docs/specs/images.md, Front): apart from
// PixiJS, so the level a zoom needs, the budget and the order of the downloads are unit tested
// without a GPU. A picture has up to four levels (64, 256, 1 024 and 2 048 pixels on its long
// side, the server clamping a level past the picture's own size to its largest); the board asks
// each frame for the level its size on screen needs, and draws the nearest level loaded meanwhile.
// Downloads run six at once, the pictures nearest the view's centre first; the textures least
// recently seen go first once the budget is passed, never one seen on this frame.
import { apiAddress } from '../api/versions.js';

/** The long side of each level, in pixels (the server's LEVEL_SIDES). */
const IMAGE_LEVEL_SIDES = [64, 256, 1024, 2048] as const;

/** The memory the textures may take, in bytes. */
const TEXTURE_BUDGET = 256 * 1024 * 1024;

/** The downloads run at once. */
export const MAX_DOWNLOADS = 6;

/**
 * levelFor
 *
 * Args:    side: a picture's long side on the screen, in device pixels
 * Returns: the smallest level at least as large, the largest beyond them
 */
export function levelFor(side: number): number {
  const level = IMAGE_LEVEL_SIDES.findIndex((levelSide) => levelSide >= side);
  return level < 0 ? IMAGE_LEVEL_SIDES.length - 1 : level;
}

/**
 * imageUrl
 *
 * Args:    hash: a picture's; level: one of its levels, or 'original' for the file sent
 * Returns: the API's path to it
 */
export function imageUrl(hash: string, level: number | 'original'): string {
  // A version's page shows the version's pictures (docs/specs/variables-and-prefabs.md, step 6)
  return apiAddress(`/v1/images/${hash}/${String(level)}`);
}

/**
 * Usage:  a texture loaded, of whatever kind the drawing uses; its size in bytes.
 */
export interface Loaded<T> {
  texture: T;
  bytes: number;
}

// A level of a picture: loaded, being loaded, or failed (not asked again)
interface Entry<T> {
  hash: string;
  level: number;
  loaded: Loaded<T> | undefined;
  state: 'wanted' | 'loading' | 'loaded' | 'failed';
  seen: number;
  priority: number;
}

/**
 * ImageCache
 *
 * Usage:  the textures of the pictures by hash and level. Each frame: begin(), then want() for
 * each picture drawn, which answers the texture to draw it with (if any), then end(), which
 * starts the downloads and drops what the budget cannot hold. `load` fetches and decodes a level;
 * `free` gives a dropped texture back to the GPU; `loadedOne` is told when one arrives.
 */
export class ImageCache<T> {
  private readonly entries = new Map<string, Entry<T>>();
  private frame = 0;
  private running = 0;
  // Whether a level was asked for, or one arrived, since the downloads were last started: a frame
  // that wants nothing new scans nothing
  private fresh = false;
  /** The bytes of the textures held. */
  bytes = 0;

  constructor(
    private readonly load: (hash: string, level: number) => Promise<Loaded<T>>,
    private readonly free: (texture: T) => void,
    private readonly loadedOne: () => void,
    private readonly budget = TEXTURE_BUDGET,
  ) {}

  /** The downloads under way. */
  get downloads(): number {
    return this.running;
  }

  /** Whether a picture of this frame is still to come: a level it wants waits, or loads. */
  get busy(): boolean {
    for (const { seen, state } of this.entries.values()) {
      if (seen === this.frame && (state === 'wanted' || state === 'loading')) {
        return true;
      }
    }

    return false;
  }

  /** The levels held. */
  get size(): number {
    return this.entries.size;
  }

  /**
   * begin
   *
   * Purpose: a frame starts: what is wanted is said again by want()
   */
  begin(): void {
    this.frame += 1;
  }

  /**
   * want
   *
   * Args:
   *   - hash:     a picture drawn on this frame
   *   - level:    the level its size on screen needs
   *   - priority: its distance to the view's centre: the nearest is loaded first
   *
   * Returns: the texture to draw it with: that level once loaded, meanwhile the nearest level
   *          loaded (the larger first); undefined while none is
   */
  want(hash: string, level: number, priority: number): T | undefined {
    const key = keyOf(hash, level);
    let entry = this.entries.get(key);

    if (!entry) {
      entry = { hash, level, loaded: undefined, state: 'wanted', seen: this.frame, priority };
      this.entries.set(key, entry);
      this.fresh = true;
    }

    entry.seen = this.frame;
    entry.priority = priority;

    if (entry.loaded) {
      return entry.loaded.texture;
    }

    // Meanwhile, the nearest level loaded, kept seen
    for (let step = 1; step < IMAGE_LEVEL_SIDES.length; step++) {
      for (const other of [level + step, level - step]) {
        const near = this.entries.get(keyOf(hash, other));

        if (near?.loaded) {
          near.seen = this.frame;
          return near.loaded.texture;
        }
      }
    }

    return undefined;
  }

  /**
   * put
   *
   * Args:    hash, level: a picture's level; loaded: its texture, already at hand (a picture
   *          just uploaded, decoded from the file itself)
   * Purpose: drawn at once, without a download
   */
  put(hash: string, level: number, loaded: Loaded<T>): void {
    const key = keyOf(hash, level);
    const entry = this.entries.get(key);

    if (entry?.loaded) {
      this.free(loaded.texture);
      return;
    }

    this.entries.set(key, {
      hash,
      level,
      loaded,
      state: 'loaded',
      seen: this.frame,
      priority: 0,
    });
    this.bytes += loaded.bytes;
  }

  /**
   * end
   *
   * Purpose: the frame's wants are known: the downloads started, nearest first, MAX_DOWNLOADS
   * at once; the textures past the budget dropped, least recently seen first
   */
  end(): void {
    if (this.fresh && this.running < MAX_DOWNLOADS) {
      this.fresh = false;
      const wanted = [...this.entries.values()]
        .filter((entry) => entry.state === 'wanted' && entry.seen === this.frame)
        .sort((a, b) => a.priority - b.priority);

      for (const entry of wanted.slice(0, MAX_DOWNLOADS - this.running)) {
        this.start(entry);
      }

      // Wanted once and no longer: forgotten
      for (const [key, entry] of this.entries) {
        if (entry.state === 'wanted' && entry.seen < this.frame) {
          this.entries.delete(key);
        }
      }
    }

    if (this.bytes > this.budget) {
      this.trim();
    }
  }

  /**
   * clear
   *
   * Purpose: every texture given back (the page leaves)
   */
  clear(): void {
    for (const entry of this.entries.values()) {
      if (entry.loaded) {
        this.free(entry.loaded.texture);
      }
    }

    this.entries.clear();
    this.bytes = 0;
  }

  private start(entry: Entry<T>): void {
    entry.state = 'loading';
    this.running += 1;
    this.load(entry.hash, entry.level).then(
      (loaded) => {
        this.running -= 1;
        this.fresh = true;

        // Dropped meanwhile (cleared): the texture goes back at once
        if (this.entries.get(keyOf(entry.hash, entry.level)) !== entry) {
          this.free(loaded.texture);
          return;
        }

        entry.loaded = loaded;
        entry.state = 'loaded';
        this.bytes += loaded.bytes;
        this.loadedOne();
      },
      () => {
        this.running -= 1;
        this.fresh = true;
        entry.state = 'failed';
        this.loadedOne();
      },
    );
  }

  // The textures least recently seen dropped until the budget holds them, never one seen on this
  // frame
  private trim(): void {
    const held = [...this.entries.entries()]
      .filter(([, entry]) => entry.loaded && entry.seen < this.frame)
      .sort((a, b) => a[1].seen - b[1].seen);

    for (const [key, entry] of held) {
      if (this.bytes <= this.budget) {
        break;
      }

      if (entry.loaded) {
        this.free(entry.loaded.texture);
        this.bytes -= entry.loaded.bytes;
      }

      this.entries.delete(key);
    }
  }
}

function keyOf(hash: string, level: number): string {
  return `${hash}/${String(level)}`;
}
