// The effects drawn over the bricks and around them (docs/specs/inspector-looks.md, step 2;
// docs/specs/shadow-and-image-fill.md): the drop shadows, the inner shadows and the bodies a layer
// blur softens. Each is a pass of its own over the instances gathered for it (effects.ts), with the
// bricks' own vertex stage and outlines (board-bricks.ts), so an effect follows its brick's shape, look
// and turn; a mesh a chunk for each pass it has bricks in, none for the others, and one for the live
// bricks. Loaded at the first brick with a shadow or an effect (board-renderer.ts), each program
// compiled at the first one of its pass.
//
// An inner shadow is drawn over its brick's body, under its border and its text. A softened body is
// drawn in the place of the sharp one, which its chunk's mesh leaves out: its half within the edge
// writes its depth, as a body does, and its other half none, so a text under the fading edge still
// shows. The boxes that blur their background are only picked here, each frame, the largest on the
// screen; board-backdrop.ts draws what is behind them.
import {
  Container,
  Mesh,
  Shader,
  State,
  type Buffer,
  type Geometry,
  type GlProgram,
} from 'pixi.js';
import {
  effectProgram,
  FILLS_GLSL,
  LIVE_INSTANCE_BYTES,
  liveGeometry,
  OUTLINE_GLSL,
  setLiveInstances,
  SIDES_GLSL,
  updateChunkInstances,
  type BricksKit,
} from './board-bricks.js';
import { boardPrograms } from './board-programs.js';
import type { View, Viewport } from './camera.js';
import type { ClipTable } from './clips.js';
import { clipResources } from './clips-glsl.js';
import {
  EffectList,
  type ChunkEffects,
  type EffectPass,
  type EffectsSource,
  gatherEffects,
  GlassPicker,
  refreshEffects,
} from './effects.js';
import type { LiveLayer } from './live-layer.js';
import { boardPaints, FILL_ROW } from './palette-glsl.js';
import { boardStyles } from './styles-glsl.js';
import { NO_IMAGE, NO_SHADOW } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { ALL_SIDES } from '@applied/contracts/style-more';

/**
 * What the effects' fragment shaders share (docs/specs/inspector-looks.md, step 2), after
 * OUTLINE_GLSL: what their instances say, the edges and the sides drawn.
 */
export const EFFECTS_GLSL = /* glsl */ `
flat in vec3 vShadow;
flat in vec4 vShade;
flat in float vSpread;
flat in float vSoft;

${SIDES_GLSL}
`;

// The shadows' fragment shader (docs/specs/shadow-and-image-fill.md): the brick's outline moved by
// the offset and blurred on both sides of its edge, as a note's layers are, outside the brick alone,
// so a fill seen through shows no shadow under it. Along the brick's smoothed edge, the share of
// the pixel the brick leaves. A spread moves the shadow's edge out, or in
// (docs/specs/inspector-looks.md, item 10); under a brick whose own edge is softened, the shadow goes
// on as far as that edge lets it through
const SHADOW_FRAGMENT = /* glsl */ `
${OUTLINE_GLSL}
${EFFECTS_GLSL}

void main() {
  float outside = 1.0 - within(bodyDistance(vLocal), vSoft);
  // A sharp shadow's edge is smoothed over a pixel
  float blur = max(vShadow.z, 0.5 / vScale);
  float shade = vShade.a * outside
    * (1.0 - smoothstep(-blur, blur, bodyDistance(vLocal - vShadow.xy) - vSpread));

  if (shade < 0.5 / 255.0) {
    discard;
  }

  finalColor = vec4(vShade.rgb * shade, shade);
}
`;

// An inner shadow: what the brick's outline, its border left out, moved by the offset and drawn in by
// the spread, does not cover of itself, blurred on both sides of its edge
const INNER_FRAGMENT = /* glsl */ `
${OUTLINE_GLSL}

${EFFECTS_GLSL}

void main() {
  float blur = max(vShadow.z, 0.5 / vScale);
  float d = bodyDistance(vLocal);
  float body = within(d + vBorder, vSoft);
  float border = vBorder;

  // With some sides alone, the shadow starts at the edge: most of it has no border
  if (vSides < ${(ALL_SIDES - 0.5).toFixed(1)}) {
    body = min(within(d, vSoft), sidedInner(vLocal, body, vSoft));
    border = 0.0;
  }

  float shade = vShade.a * body
    * smoothstep(-blur, blur, bodyDistance(vLocal - vShadow.xy) + border + vSpread);

  if (shade < 0.5 / 255.0) {
    discard;
  }

  finalColor = vec4(vShade.rgb * shade, shade);
}
`;

// A softened body: its fills and its border, each edge blurred over the blur's units on both sides, its
// dashes melted into their mean. RIM draws the half past the edge, the other program the half within
const SOFT_FRAGMENT = /* glsl */ `
${OUTLINE_GLSL}

${EFFECTS_GLSL}
${FILLS_GLSL}

void main() {
  vec4 under = vec4(vFill, 1.0) * vLook.z;

  if (vCoverage >= 0.0) {
#ifdef RIM
    discard;
#endif
    finalColor = styledOver(under, vec2(0.0)) * vCoverage;
    return;
  }

  float d = bodyDistance(vLocal);
  float outer = within(d, vSoft);

#ifdef RIM
  if (outer >= 0.5) {
    discard;
  }
#else
  if (outer < 0.5) {
    discard;
  }
#endif

  float inner = within(d + vBorder, vSoft);

  if (vSides < ${(ALL_SIDES - 0.5).toFixed(1)}) {
    inner = min(outer, sidedInner(vLocal, inner, vSoft));
  }

  float ring = outer - inner;
  float on = vDashed > 0.5 ? DASH / PERIOD : 1.0;
  float inked = ring * on * vInk.a;
  finalColor = styledOver(under, vLocal) * (outer - ring * on) + vec4(vInk.rgb * inked, inked);

  if (finalColor.a < 0.5 / 255.0) {
    discard;
  }
}
`;

// The words of a live brick
const LIVE_WORDS = LIVE_INSTANCE_BYTES / 4;

type EffectMesh = Mesh<Geometry, Shader>;

// The meshes drawing a list of instances, and that list for a chunk
interface Drawn {
  effects: ChunkEffects;
  meshes: EffectMesh[];
}

// A chunk's: what each pass draws of it, and every mesh, to place them
interface ChunkDrawn {
  instances: ArrayBuffer;
  drawn: Drawn[];
  meshes: readonly EffectMesh[];
  glass: ChunkEffects | undefined;
  cx: number;
  cy: number;
}

// The live bricks' of a pass
interface LiveDrawn {
  pass: EffectPass;
  list: EffectList;
  meshes: EffectMesh[];
}

const NO_MESHES: readonly EffectMesh[] = [];
const DRAWN_PASSES = ['drop', 'inner', 'soft'] as const;

// A fill's paint's opacity, as the board has it now
const fillAlpha = (paint: number): number => boardPaints.rgba(FILL_ROW, paint) & 0xff;

/** The layers of the stage the effects are drawn in. */
export interface EffectLayers {
  readonly bodies: Container;
  readonly shadows: Container;
}

/**
 * BoardEffects
 *
 * Usage:  made with its two layers: `bodies` in the stage after the bricks, the pictures and the icons,
 *         `shadows` after it;         addChunk(), chunkChanged() and removeChunk() as chunks reach, change on and leave the GPU;
 *         each frame, hide(), then the meshes of the chunks drawn placed (meshesOf), then update().
 */
export class BoardEffects {
  /** The boxes whose background is blurred this frame. */
  readonly glass = new GlassPicker();
  // The softened bodies' halves within their edges, the inner shadows, then the halves past the edges,
  // which are drawn over what lies under them
  private readonly cores = new Container();
  private readonly inners = new Container();
  private readonly rims = new Container();
  private readonly chunks = new Map<string, ChunkDrawn>();
  private readonly live: LiveDrawn[];
  private readonly liveGlass = new EffectList();
  // The live bricks' instances as words, made again when their buffer grew
  private liveWords = new Uint32Array(0);
  // What is drawn in a frame's slot, its opacity: one function, not one a frame
  private clips: ClipTable | undefined;
  private readonly fade = (slot: number): number => this.clips?.fadeOf(slot) ?? 1;
  private shadowProgram: GlProgram | undefined;
  private innerProgram: GlProgram | undefined;
  private corePrograms: { core: GlProgram; rim: GlProgram } | undefined;

  /**
   * constructor
   *
   * Args:    layers: those it draws in; kit: the bricks' program and quad; upload: a buffer sent to the
   *          GPU now
   */
  constructor(
    private readonly layers: EffectLayers,
    private readonly kit: BricksKit,
    private readonly upload: (buffer: Buffer) => void,
  ) {
    layers.bodies.addChild(this.cores, this.inners, this.rims);
    this.live = DRAWN_PASSES.map((pass) => ({ pass, list: new EffectList(), meshes: [] }));
  }

  /**
   * addChunk
   *
   * Args:    key, cx, cy: the chunk's; chunk: it, just loaded; frames: the slots of its bricks' frames;
   *          places: their styles' in the table, by index
   * Returns: the bytes its effects take on the GPU, 0 for most chunks
   */
  addChunk(
    key: string,
    cx: number,
    cy: number,
    chunk: EffectsSource,
    frames?: Float32Array,
    places?: ReadonlyMap<number, number>,
  ): number {
    const gathered = gatherEffects(chunk, frames, places);
    const drawn: Drawn[] = [];
    let bytes = 0;

    for (const pass of DRAWN_PASSES) {
      const effects = gathered[pass];

      if (effects) {
        const geometry = liveGeometry(this.kit, effects.instances, effects.index.length, true);
        const meshes = this.meshes(pass, geometry);
        this.upload(geometry.getBuffer('aRect'));
        bytes += effects.instances.byteLength;
        drawn.push({ effects, meshes });
      }
    }

    if (drawn.length > 0 || gathered.glass) {
      const meshes = drawn.flatMap((one) => one.meshes);

      for (const mesh of meshes) {
        mesh.visible = false;
      }

      this.chunks.set(key, {
        instances: chunk.instances,
        drawn,
        meshes,
        glass: gathered.glass,
        cx,
        cy,
      });
    }

    return bytes;
  }

  /**
   * chunkChanged
   *
   * Args:    key: a chunk's, some of its bricks hidden or shown by the live layer
   * Purpose: their effects go and come back with them
   */
  chunkChanged(key: string): void {
    const chunk = this.chunks.get(key);

    if (!chunk) {
      return;
    }

    for (const { effects, meshes } of chunk.drawn) {
      refreshEffects(effects, chunk.instances);

      if (meshes[0]) {
        updateChunkInstances(meshes[0]);
      }
    }

    if (chunk.glass) {
      refreshEffects(chunk.glass, chunk.instances);
    }
  }

  /** A chunk gone from the GPU: its effects with it. */
  removeChunk(key: string): void {
    const chunk = this.chunks.get(key);
    this.chunks.delete(key);

    for (const { meshes } of chunk?.drawn ?? []) {
      meshes[0]?.geometry.getBuffer('aRect').destroy();

      for (const mesh of meshes) {
        mesh.destroy();
      }
    }
  }

  /** Just before a frame is rendered: a layer whose program is still being compiled left out of it
   * (board-programs.ts). */
  holdBack(): void {
    const { shadowProgram, innerProgram, corePrograms } = this;
    this.layers.shadows.visible = !shadowProgram || boardPrograms.ready(shadowProgram);
    this.inners.visible = !innerProgram || boardPrograms.ready(innerProgram);
    this.cores.visible = !corePrograms || boardPrograms.ready(corePrograms.core);
    this.rims.visible = !corePrograms || boardPrograms.ready(corePrograms.rim);
  }

  /** Every chunk's effects hidden, before those of the chunks drawn are placed. */
  hide(): void {
    for (const { meshes } of this.chunks.values()) {
      for (const mesh of meshes) {
        mesh.visible = false;
      }
    }
  }

  /** The meshes of a chunk's effects, to place as its own; none for most. */
  meshesOf(key: string): readonly EffectMesh[] {
    return this.chunks.get(key)?.meshes ?? NO_MESHES;
  }

  /**
   * gatherLive
   *
   * Args:    live: the live layer, whose instances changed
   * Purpose: its bricks' effects gathered and sent again
   */
  gatherLive(live: LiveLayer): void {
    if (this.liveWords.buffer !== live.instances.buffer) {
      this.liveWords = new Uint32Array(live.instances.buffer);
    }

    this.liveGlass.reset();

    for (const { list } of this.live) {
      list.reset();
    }

    for (const brick of live.drawn) {
      const { fields } = brick;
      const shadow = fields?.shadow ?? NO_SHADOW;

      if (!fields || (shadow === NO_SHADOW && !fields.styleMore)) {
        continue;
      }

      const at = brick.slot * LIVE_WORDS;
      const pictured = fields.image !== NO_IMAGE;

      for (const { pass, list } of this.live) {
        list.gather(
          pass,
          this.liveWords,
          at,
          brick.rank,
          brick.clip,
          fields.shape,
          pictured,
          shadow,
          fields.styleMore,
          brick.style,
        );
      }

      this.liveGlass.gather(
        'glass',
        this.liveWords,
        at,
        brick.rank,
        brick.clip,
        fields.shape,
        pictured,
        shadow,
        fields.styleMore,
        brick.style,
      );
    }

    for (const drawn of this.live) {
      const { pass, list } = drawn;

      if (list.count > 0 && drawn.meshes.length === 0) {
        drawn.meshes = this.meshes(pass, liveGeometry(this.kit, list.data, 0, true));
      }

      for (const mesh of drawn.meshes) {
        setLiveInstances(mesh, list.data, list.count);
      }
    }
  }

  /**
   * placeLive
   *
   * Args:    place: places a mesh at the live layer's origin
   * Returns: the draws they take
   */
  placeLive(place: (mesh: EffectMesh) => void): number {
    let draws = 0;

    for (const { meshes } of this.live) {
      for (const mesh of meshes) {
        if (mesh.renderable) {
          place(mesh);
          draws += 1;
        }
      }
    }

    return draws;
  }

  /**
   * pickGlass
   *
   * Args:    squares: the chunks drawn, undefined below the squares' zoom, where nothing is blurred;
   *          live: the live layer, whose boxes count where no chunk is drawn too (a page just
   *          written, not baked yet); view, viewport: what is shown
   * Returns: how many boxes have their background blurred this frame
   */
  pickGlass(
    squares: readonly { cx: number; cy: number }[] | undefined,
    live: LiveLayer,
    view: View,
    viewport: Viewport,
  ): number {
    const { glass } = this;
    glass.begin(view.centerX, view.centerY, view.scale, viewport.width, viewport.height);

    if (squares) {
      this.clips = live.clips;
      const { fade } = this;
      for (const { glass: boxes, cx, cy } of this.chunks.values()) {
        if (boxes && isAmong(squares, cx, cy)) {
          glass.offer(
            boxes.instances,
            boxes.index.length,
            cx * CHUNK_SIZE,
            cy * CHUNK_SIZE,
            fillAlpha,
            fade,
          );
        }
      }

      const { origin } = live;
      glass.offer(this.liveGlass.data, this.liveGlass.count, origin.x, origin.y, fillAlpha, fade);
    }

    glass.end();

    return glass.count;
  }

  // The meshes drawing a pass's instances, in its layer
  private meshes(pass: EffectPass, geometry: Geometry): EffectMesh[] {
    if (pass === 'drop') {
      this.shadowProgram ??= effectProgram(SHADOW_FRAGMENT, 'SHADOW_PASS');
      return [add(this.layers.shadows, effectMesh(geometry, this.shadowProgram, false))];
    }

    if (pass === 'inner') {
      this.innerProgram ??= effectProgram(INNER_FRAGMENT, 'INNER_PASS');
      return [add(this.inners, effectMesh(geometry, this.innerProgram, false))];
    }

    this.corePrograms ??= {
      core: effectProgram(SOFT_FRAGMENT, 'SOFT_PASS'),
      rim: effectProgram(SOFT_FRAGMENT, 'SOFT_PASS', 'RIM'),
    };
    const { core, rim } = this.corePrograms;

    return [
      add(this.cores, effectMesh(geometry, core, true)),
      add(this.rims, effectMesh(geometry, rim, false)),
    ];
  }
}

function add(layer: Container, mesh: EffectMesh): EffectMesh {
  layer.addChild(mesh);
  return mesh;
}

const isAmong = (squares: readonly { cx: number; cy: number }[], cx: number, cy: number): boolean =>
  squares.some((square) => square.cx === cx && square.cy === cy);

// A mesh tested against the bricks' depths, and written to them or not
function effectMesh(geometry: Geometry, glProgram: GlProgram, writes: boolean): EffectMesh {
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = writes;

  return new Mesh({
    geometry,
    shader: new Shader({
      glProgram,
      resources: {
        uPalette: boardPaints.source,
        uStyles: boardStyles.source,
        ...clipResources(),
      },
    }),
    state,
  });
}
