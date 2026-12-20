// The bricks drawn with a style past their columns (docs/specs/inspector-looks.md, Drawing): several
// fills and gradients, corners and sides one by one, flipped. They leave the bricks' mesh, as the boxes
// filled with a picture do (PICTURE_FLAG), and are drawn here by the bricks' own shader with a style
// (styledProgram, board-bricks.ts), each naming its style's place in one table (style-table.ts). A
// chunk that has some has one more buffer, drawn twice; one without has nothing more; the live ones
// have a buffer of their own, written again when one of them changed.
//
// Drawn twice, because their place in the order of the draws is not their place on the board: the
// pixels that hide what is under them first, before every brick, so that a plain brick, a picture
// or an icon over one of them has its smoothed edges and what it lets through drawn over it; then
// the others, its own edges and what is seen through, once the bricks and the pictures are there.
// The depth buffer, written by both, keeps the board's order between them (depth.ts).
import { NO_IMAGE } from '@applied/contracts/brick';
import { parseStyle } from '@applied/contracts/style-more';
import { Buffer, BufferUsage, Container, Geometry, Mesh, Shader, State } from 'pixi.js';
import { CLIP_OFFSET, LIVE_INSTANCE_BYTES, styledProgram, type BricksKit } from './board-bricks.js';
import { boardPrograms } from './board-programs.js';
import { clipResources } from './clips-glsl.js';
import { softened } from './effect-kinds.js';
import { ANGLE_OFFSET, FILL_OFFSET, INSTANCE_BYTES, LOOK_OFFSET } from './gpu-layout.js';
import type { LiveBrick } from './live-layer.js';
import { boardPaints } from './palette-glsl.js';
import { gatherStyled, refreshStyled, STYLED_WORDS, type ChunkStyled } from './style-table.js';
import { drawnStyled } from './styled-bricks.js';
import { boardStyles } from './styles-glsl.js';

type BrickMesh = Mesh<Geometry, Shader>;

// The words of a live brick, before its style's place
const LIVE_WORDS = LIVE_INSTANCE_BYTES / 4;

// The two draws of a buffer: the pixels that hide what is under them, then the others
interface Pair {
  geometry: Geometry;
  solid: BrickMesh;
  clear: BrickMesh;
}

interface ChunkPair extends Pair {
  gathered: ChunkStyled;
  instances: ArrayBuffer;
}

/**
 * StyledLayer
 *
 * Usage:  `solid` in the stage under every brick, `clear` over the pictures; add() and drop() as
 *         chunks come and go. Each frame: setLive() when the live bricks changed, then hide(), show()
 *         for each chunk drawn and showLive().
 */
export class StyledLayer {
  readonly solid = new Container();
  readonly clear = new Container();
  private readonly chunks = new Map<string, ChunkPair>();
  // Made with the first brick drawn with a style: a board with none compiles nothing
  private shaders: { solid: Shader; clear: Shader } | undefined;
  private live: Pair | undefined;
  private floats = new Float32Array(16 * STYLED_WORDS);
  private words = new Uint32Array(this.floats.buffer);
  private count = 0;
  // The live bricks with a place in the table, and the places they took
  private readonly placed = new Map<LiveBrick, number>();

  constructor(private readonly kit: BricksKit) {}

  /**
   * add
   *
   * Args:    key: a chunk's; chunk: it, just loaded; frames: the slots of its bricks' frames
   * Returns: the places its bricks' styles took, by their index, undefined when none is drawn with
   *          one; its buffer is uploaded by the caller's frame, with the others
   */
  add(
    key: string,
    chunk: Parameters<typeof gatherStyled>[0],
    frames: Float32Array | undefined,
  ): ReadonlyMap<number, number> | undefined {
    const gathered = gatherStyled(chunk, frames, boardStyles.table);

    if (!gathered) {
      return undefined;
    }

    this.chunks.set(key, {
      ...this.pair(gathered.instances, gathered.index.length),
      gathered,
      instances: chunk.instances,
    });

    return gathered.places;
  }

  /**
   * bytesOf
   *
   * Args:    key: a chunk's
   * Returns: the bytes its bricks drawn with a style take on the GPU, 0 for none
   */
  bytesOf(key: string): number {
    return this.chunks.get(key)?.gathered.instances.byteLength ?? 0;
  }

  /**
   * drop
   *
   * Args:    key: a chunk gone from the GPU
   * Purpose: its buffer freed, the places of its styles given back
   */
  drop(key: string): void {
    const chunk = this.chunks.get(key);

    if (!chunk) {
      return;
    }

    this.chunks.delete(key);

    for (const place of chunk.gathered.places.values()) {
      boardStyles.table.give(place);
    }

    chunk.geometry.getBuffer('aRect').destroy();
    chunk.solid.destroy();
    chunk.clear.destroy();
    chunk.geometry.destroy();
  }

  /**
   * refresh
   *
   * Args:    key: a chunk whose instances the live layer changed
   * Purpose: its bricks hidden or shown here as they are there
   */
  refresh(key: string): void {
    const chunk = this.chunks.get(key);

    if (chunk) {
      refreshStyled(chunk.gathered, chunk.instances);
      chunk.geometry.getBuffer('aRect').update();
    }
  }

  /**
   * setLive
   *
   * Args:    bricks: the live ones drawn, each at its slot; instances: their buffer
   * Purpose: those drawn with a style written in their own buffer, and every one with a style given
   *          its place in the table, its old one given back after, so that a style they keep stays
   */
  setLive(bricks: readonly LiveBrick[], instances: Float32Array<ArrayBuffer>): void {
    const { table } = boardStyles;
    const before = [...this.placed.values()];
    this.placed.clear();
    this.count = 0;
    let from: Uint32Array | undefined;

    for (const brick of bricks) {
      const fields = brick.fields;
      brick.style = 0;

      if (!fields?.styleMore) {
        continue;
      }

      const styled = drawnStyled(fields.shape, fields.look ?? 0, parseStyle(fields.styleMore));
      const pictured = fields.image !== NO_IMAGE;

      if (!styled && !pictured) {
        continue;
      }

      brick.style = table.take(fields.styleMore);
      this.placed.set(brick, brick.style);

      // The pictures' layer draws those filled with one, the effects' those softened
      if (pictured || softened(fields.shape, false, fields.styleMore) > 0) {
        continue;
      }

      from ??= new Uint32Array(instances.buffer);
      this.grow(this.count + 1);
      const at = this.count * STYLED_WORDS;

      for (let word = 0; word < LIVE_WORDS; word++) {
        this.words[at + word] = from[brick.slot * LIVE_WORDS + word] ?? 0;
      }

      this.floats[at + LIVE_WORDS] = brick.style;
      this.count += 1;
    }

    for (const place of before) {
      table.give(place);
    }

    if (this.count === 0 && !this.live) {
      return;
    }

    this.live ??= this.pair(this.floats, 0);
    const buffer = this.live.geometry.getBuffer('aRect');

    if (buffer.data === this.floats) {
      buffer.update();
    } else {
      buffer.data = this.floats;
    }

    this.live.geometry.instanceCount = this.count;
  }

  /**
   * holdBack
   *
   * Purpose: just before a frame is rendered: a layer whose program is still being compiled left
   * out of it (board-programs.ts)
   */
  holdBack(): void {
    if (this.shaders) {
      this.solid.visible = boardPrograms.ready(this.shaders.solid.glProgram);
      this.clear.visible = boardPrograms.ready(this.shaders.clear.glProgram);
    }
  }

  /**
   * hide
   *
   * Purpose: a frame starts: no chunk shown yet
   */
  hide(): void {
    for (const { solid, clear } of this.chunks.values()) {
      solid.visible = false;
      clear.visible = false;
    }
  }

  /**
   * show
   *
   * Args:    key: a chunk drawn; place: puts a mesh where the chunk is
   * Returns: the draws made: 2, or 0 for a chunk with no brick drawn here
   */
  show(key: string, place: (mesh: Container) => void): number {
    const chunk = this.chunks.get(key);

    if (!chunk || chunk.gathered.index.length === 0) {
      return 0;
    }

    place(chunk.solid);
    place(chunk.clear);

    return 2;
  }

  /**
   * showLive
   *
   * Args:    place: puts a mesh at the live layer's origin
   * Returns: the draws made: 2, or 0 while no live brick is drawn here
   */
  showLive(place: (mesh: Container) => void): number {
    if (!this.live) {
      return 0;
    }

    place(this.live.solid);
    place(this.live.clear);
    this.live.solid.renderable = this.count > 0;
    this.live.clear.renderable = this.count > 0;

    return this.count > 0 ? 2 : 0;
  }

  // Room for this many live bricks
  private grow(needed: number): void {
    if (needed * STYLED_WORDS <= this.floats.length) {
      return;
    }

    const grown = new Float32Array(this.floats.length * 2);
    const words = new Uint32Array(grown.buffer);
    words.set(this.words);
    this.floats = grown;
    this.words = words;
  }

  // The two meshes drawing `count` bricks of `instances`
  private pair(instances: Float32Array<ArrayBuffer>, count: number): Pair {
    const buffer = new Buffer({
      data: instances,
      usage: BufferUsage.VERTEX | BufferUsage.COPY_DST,
    });
    const instanced = (
      format: 'float32x4' | 'unorm8x4' | 'unorm16x2' | 'float32',
      offset: number,
    ) => ({ buffer, format, stride: STYLED_WORDS * 4, offset, instance: true });
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.kit.corners, format: 'float32x2' },
        aRect: instanced('float32x4', 0),
        aFill: instanced('unorm8x4', FILL_OFFSET),
        aAngle: instanced('unorm16x2', ANGLE_OFFSET),
        aLook: instanced('unorm16x2', LOOK_OFFSET),
        aRank: instanced('float32', INSTANCE_BYTES),
        aClip: instanced('float32', CLIP_OFFSET),
        aStyled: instanced('float32', LIVE_INSTANCE_BYTES),
      },
      indexBuffer: this.kit.triangles,
      instanceCount: count,
    });
    this.shaders ??= { solid: shader(true), clear: shader(false) };
    const solid = new Mesh({ geometry, shader: this.shaders.solid, state: tested() });
    const clear = new Mesh({ geometry, shader: this.shaders.clear, state: tested() });
    this.solid.addChild(solid);
    this.clear.addChild(clear);

    return { geometry, solid, clear };
  }
}

// Tested and written, as a brick is
function tested(): State {
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = true;
  return state;
}

function shader(solid: boolean): Shader {
  return new Shader({
    glProgram: styledProgram(solid),
    resources: {
      uPalette: boardPaints.source,
      uStyles: boardStyles.source,
      ...clipResources(),
    },
  });
}
