// The boxes filled with a picture (docs/specs/shadow-and-image-fill.md): each is drawn whole here,
// in the pictures' layer, by the bricks' own shader with a picture in the place of its fill
// (pictureFillProgram, board-bricks.ts), the bricks' mesh leaving it out (PICTURE_FLAG). Drawing
// the fill, the picture, the border and the dashes in one pass, from one distance to the outline,
// leaves no fringe of the fill around the picture, at any zoom and angle. A box whose texture is
// loaded takes one draw, its mesh kept for the next frames; the others are drawn in their
// picture's average colour, all in one draw. Which box gets a texture is the pictures' layer's to
// say (board-images.ts), which counts them with its pictures. Nothing is sent to the GPU for a box
// that did not change.
import {
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  Mesh,
  Shader,
  State,
  type GlProgram,
  type Texture,
} from 'pixi.js';
import { CLIP_OFFSET, LIVE_INSTANCE_BYTES, pictureFillProgram } from './board-bricks.js';
import { boardPrograms } from './board-programs.js';
import { clipResources } from './clips-glsl.js';
import { ANGLE_OFFSET, FILL_OFFSET, INSTANCE_BYTES, LOOK_OFFSET } from './gpu-layout.js';
import { boardPaints } from './palette-glsl.js';
import { boardStyles } from './styles-glsl.js';

/** The bytes of a filled box: a live brick's, its picture's average colour, its spans, and its style's
 * place (docs/specs/inspector-looks.md). */
export const FILL_INSTANCE_BYTES = LIVE_INSTANCE_BYTES + 16;
const WORDS = FILL_INSTANCE_BYTES / 4;
const BRICK_WORDS = INSTANCE_BYTES / 4;
const CLIP_WORD = CLIP_OFFSET / 4;
const AVERAGE_WORD = LIVE_INSTANCE_BYTES / 4;

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

/**
 * FilledBox
 *
 * Usage:  a box to draw this frame: its instance (`words` from word `at`, as the bricks' shader
 *         reads it), its place from the layer's origin, its order, the slot of the frame it is drawn
 *         within (clips.ts), its picture's average colour
 *         and the share of the picture its sides span (pictureSpan, images.ts), and its style's
 *         place in the table of the styles, 0 for none.
 */
export interface FilledBox {
  words: Uint32Array;
  at: number;
  x: number;
  y: number;
  order: number;
  clip: number;
  average: number;
  spanX: number;
  spanY: number;
  style: number;
}

// Instances in a buffer the GPU holds too, as floats and words, and the mesh drawing them
interface Batch {
  mesh: Mesh<Geometry, Shader>;
  floats: Float32Array<ArrayBuffer>;
  words: Uint32Array;
  texture: Texture | undefined;
  /** Whether a word changed since the buffer was last sent. */
  changed: boolean;
}

/**
 * PictureFills
 *
 * Usage:  `layer` in the pictures' layer. Each frame: begin(), add() for each box in view, then
 *         end(), which sends what changed and answers the draws made.
 */
export class PictureFills {
  readonly layer = new Container();
  /** The boxes drawn with their texture since begin(). */
  texturedCount = 0;
  private flatCount = 0;
  private flat: Batch | undefined;
  private readonly textured: Batch[] = [];
  private readonly corners = new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX });
  private readonly triangles = new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX });
  // Made at the first box met: a board with none compiles nothing
  private flatProgram: GlProgram | undefined;
  private texturedProgram: GlProgram | undefined;

  /**
   * begin
   *
   * Purpose: a frame starts, no box drawn yet
   */
  begin(): void {
    this.texturedCount = 0;
    this.flatCount = 0;
  }

  /**
   * add
   *
   * Args:    box: a box in view (read at once, so the caller may reuse it); texture: its
   *          picture's, undefined while none is loaded
   */
  add(box: FilledBox, texture: Texture | undefined): void {
    if (texture) {
      const slot = (this.textured[this.texturedCount] ??= this.batch(1, texture));
      this.texturedCount += 1;
      write(slot, 0, box);

      if (slot.texture !== texture && slot.mesh.shader) {
        slot.texture = texture;
        slot.mesh.shader.resources['uImage'] = texture.source;
        slot.mesh.shader.resources['uSampler'] = texture.source.style;
      }

      return;
    }

    this.flat ??= this.batch(64, undefined);

    if ((this.flatCount + 1) * WORDS > this.flat.floats.length) {
      const grown = new Float32Array(this.flat.floats.length * 2);
      const words = new Uint32Array(grown.buffer);
      words.set(this.flat.words);
      this.flat.floats = grown;
      this.flat.words = words;
      this.flat.changed = true;
    }

    write(this.flat, this.flatCount, box);
    this.flatCount += 1;
  }

  /**
   * end
   *
   * Returns: the draws made: one for the boxes in their picture's average colour, one a box
   *          textured
   */
  end(): number {
    if (this.flat) {
      send(this.flat, this.flatCount);
    }

    this.textured.forEach((slot, i) => {
      send(slot, i < this.texturedCount ? 1 : 0);
    });

    return (this.flatCount > 0 ? 1 : 0) + this.texturedCount;
  }

  // A mesh for `capacity` boxes, with a texture or in their average colour
  private batch(capacity: number, texture: Texture | undefined): Batch {
    const floats = new Float32Array(capacity * WORDS);
    const buffer = new Buffer({ data: floats, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    const instanced = (
      format: 'float32x4' | 'float32x2' | 'unorm8x4' | 'unorm16x2' | 'float32',
      offset: number,
    ) => ({ buffer, format, stride: FILL_INSTANCE_BYTES, offset, instance: true });
    const geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.corners, format: 'float32x2' },
        aRect: instanced('float32x4', 0),
        aFill: instanced('unorm8x4', FILL_OFFSET),
        aAngle: instanced('unorm16x2', ANGLE_OFFSET),
        aLook: instanced('unorm16x2', LOOK_OFFSET),
        aRank: instanced('float32', INSTANCE_BYTES),
        aClip: instanced('float32', CLIP_OFFSET),
        aAverage: instanced('unorm8x4', LIVE_INSTANCE_BYTES),
        aSpan: instanced('float32x2', LIVE_INSTANCE_BYTES + 4),
        aStyled: instanced('float32', LIVE_INSTANCE_BYTES + 12),
      },
      indexBuffer: this.triangles,
      instanceCount: 0,
    });
    const shader = texture
      ? new Shader({
          glProgram: (this.texturedProgram ??= pictureFillProgram(false)),
          resources: {
            uImage: texture.source,
            uSampler: texture.source.style,
            uPalette: boardPaints.source,
            uStyles: boardStyles.source,
            ...clipResources(),
          },
        })
      : new Shader({
          glProgram: (this.flatProgram ??= pictureFillProgram(true)),
          resources: {
            uPalette: boardPaints.source,
            uStyles: boardStyles.source,
            ...clipResources(),
          },
        });
    // Tested and written, as a brick is
    const state = State.for2d();
    state.depthTest = true;
    state.depthMask = true;
    const mesh = new Mesh({ geometry, shader, state });
    mesh.renderable = false;
    this.layer.addChild(mesh);

    return {
      mesh,
      floats,
      words: new Uint32Array(floats.buffer),
      texture,
      changed: true,
    };
  }
}

// A box's own place, order, spans and frame, written as floats and read back as words
const scratch = new Float32Array(7);
const scratchWords = new Uint32Array(scratch.buffer);

// A box written as instance `slot` of a batch, which is marked changed when a word differs
function write(batch: Batch, slot: number, box: FilledBox): void {
  const to = slot * WORDS;
  scratch[0] = box.x;
  scratch[1] = box.y;
  scratch[2] = box.order;
  scratch[3] = box.spanX;
  scratch[4] = box.spanY;
  scratch[5] = box.clip;
  scratch[6] = box.style;
  put(batch, to, scratchWords[0] ?? 0);
  put(batch, to + 1, scratchWords[1] ?? 0);

  for (let word = 2; word < BRICK_WORDS; word++) {
    put(batch, to + word, box.words[box.at + word] ?? 0);
  }

  put(batch, to + BRICK_WORDS, scratchWords[2] ?? 0);
  put(batch, to + CLIP_WORD, scratchWords[5] ?? 0);
  const { average } = box;
  // Red first in memory, as the bytes of a little-endian word
  put(
    batch,
    to + AVERAGE_WORD,
    ((average >> 16) & 0xff) | (average & 0xff00) | ((average & 0xff) << 16),
  );
  put(batch, to + AVERAGE_WORD + 1, scratchWords[3] ?? 0);
  put(batch, to + AVERAGE_WORD + 2, scratchWords[4] ?? 0);
  put(batch, to + AVERAGE_WORD + 3, scratchWords[6] ?? 0);
}

// A word of a batch set, the batch marked changed when it differs
function put(batch: Batch, at: number, value: number): void {
  if (batch.words[at] !== value >>> 0) {
    batch.words[at] = value;
    batch.changed = true;
  }
}

// A batch drawing `count` boxes, its buffer sent when they changed
function send(batch: Batch, count: number): void {
  const buffer = batch.mesh.geometry.getBuffer('aRect');

  if (count > 0 && batch.changed) {
    if (buffer.data === batch.floats) {
      buffer.update();
    } else {
      buffer.data = batch.floats;
    }

    batch.changed = false;
  }

  batch.mesh.geometry.instanceCount = count;
  // Not before its program is compiled (board-programs.ts)
  const program = batch.mesh.shader?.glProgram;
  batch.mesh.renderable = count > 0 && (!program || boardPrograms.ready(program));
}
