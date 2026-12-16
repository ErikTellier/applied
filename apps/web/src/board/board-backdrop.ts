// The background blur (docs/specs/inspector-looks.md, item 12): what lies behind a box seen through,
// blurred. Loaded at the first one shown, and nothing of it is allocated on a frame without one.
//
// The blurred boxes picked for the frame (GlassPicker) cut the page's one drawing order: the stage is
// drawn in parts, each the depths between two of them (boardClips.setDepths), into a texture the size
// of the canvas, for the canvas itself cannot be read while it is drawn. Between two parts, what is
// drawn so far, behind the box, is copied around it at a half, a quarter, or less for a wide blur,
// blurred along its rows then its columns, and laid back as a pane of the box's own outline, which the
// next part draws the box over. The texture is then copied to the canvas. So a box blurs all that is
// under it whatever draws it, its neighbours' panes and shadows included, and nothing over it. The
// depth buffer is kept from one part to the next, so the parts add up to the same page.
//
// Each step is a render of its own, its quads placed in clip space; every texture is read by the
// pixel it is written at, so nothing moves by a fraction of one while the view does.
import {
  Buffer,
  BufferUsage,
  Container,
  Geometry,
  GlProgram,
  Mesh,
  RenderTarget,
  Shader,
  State,
  Texture,
  TextureSource,
  UniformGroup,
  type WebGLRenderer,
} from 'pixi.js';
import { effectProgram, liveGeometry, OUTLINE_GLSL, type BricksKit } from './board-bricks.js';
import { EFFECTS_GLSL } from './board-effects.js';
import { boardPrograms } from './board-programs.js';
import type { View, Viewport } from './camera.js';
import { boardClips, clipResources } from './clips-glsl.js';
import { depthBehind } from './depth.js';
import { EFFECT_WORDS, MAX_GLASS, type Glass, type GlassPicker } from './effects.js';
import { boardPaints } from './palette-glsl.js';
import { boardStyles } from './styles-glsl.js';

// The blur's reach on each side of a pixel, in texels of the copy it is worked out on, and the
// smallest share the page is copied at
const REACH = 6;
const MAX_SHARE = 32;

// How long the textures are kept once no box asks for them, in ms: a view moved past one and back
const KEPT_MS = 2_000;

const CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// A quad over the pixels uTo (from, to) of a target of uSize pixels
const QUAD_VERTEX = `#version 300 es
in vec2 aPosition;
uniform vec4 uTo;
uniform vec2 uSize;
void main() {
  gl_Position = vec4(mix(uTo.xy, uTo.zw, aPosition) / uSize * 2.0 - 1.0, 0.0, 1.0);
}
`;

// The page copied at one pixel in uShare: the mean of the uShare × uShare pixels of each, read two by
// two between their centres. uFrom is the first pixel copied
const SHRINK_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uFrom;
uniform vec4 uLimits;
uniform float uShare;
out vec4 finalColor;
void main() {
  vec2 pixel = uFrom + floor(gl_FragCoord.xy) * uShare;
  vec2 texel = 1.0 / vec2(textureSize(uImage, 0));
  int taps = max(int(uShare * 0.5), 1);
  vec4 sum = vec4(0.0);
  for (int y = 0; y < taps; y++) {
    for (int x = 0; x < taps; x++) {
      vec2 at = uShare < 1.5 ? vec2(0.5) : vec2(x, y) * 2.0 + 1.0;
      sum += texture(uImage, clamp(pixel + at, uLimits.xy, uLimits.zw) * texel);
    }
  }
  finalColor = sum / float(taps * taps);
}
`;

// The copy blurred along uStep: a bell whose width is half the blur's radius, held to the copy
const BLUR_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec4 uLimits;
uniform vec2 uStep;
uniform float uRadius;
out vec4 finalColor;
void main() {
  vec2 texel = 1.0 / vec2(textureSize(uImage, 0));
  float bell = -2.0 / max(uRadius * uRadius, 0.01);
  vec4 sum = vec4(0.0);
  float weights = 0.0;
  for (int i = -${String(REACH)}; i <= ${String(REACH)}; i++) {
    float weight = exp(float(i * i) * bell);
    sum += texture(uImage, clamp(gl_FragCoord.xy + uStep * float(i), uLimits.xy, uLimits.zw) * texel) * weight;
    weights += weight;
  }
  finalColor = sum / weights;
}
`;

const COPY_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D uImage;
out vec4 finalColor;
void main() {
  finalColor = vec4(texelFetch(uImage, ivec2(gl_FragCoord.xy), 0).rgb, 1.0);
}
`;

// The pane: what was blurred, within the box's outline
const PANE_FRAGMENT = /* glsl */ `
${OUTLINE_GLSL}

${EFFECTS_GLSL}

uniform sampler2D uImage;
uniform vec2 uFrom;
uniform vec4 uLimits;
uniform float uShare;

void main() {
  float shown = within(bodyDistance(vLocal), vSoft);

  if (shown <= 0.0) {
    discard;
  }

  vec2 at = clamp((gl_FragCoord.xy - uFrom) / uShare, uLimits.xy, uLimits.zw);
  finalColor = vec4(texture(uImage, at / vec2(textureSize(uImage, 0))).rgb, 1.0) * shown;
}
`;

type QuadMesh = Mesh<Geometry, Shader>;

// What a step reads, sent when it is written again
type StepUniforms = UniformGroup<{
  uTo: { value: Float32Array; type: 'vec4<f32>' };
  uSize: { value: Float32Array; type: 'vec2<f32>' };
  uFrom: { value: Float32Array; type: 'vec2<f32>' };
  uLimits: { value: Float32Array; type: 'vec4<f32>' };
  uStep: { value: Float32Array; type: 'vec2<f32>' };
  uShare: { value: number; type: 'f32' };
  uRadius: { value: number; type: 'f32' };
}>;

const stepUniforms = (): StepUniforms =>
  new UniformGroup({
    uTo: { value: new Float32Array(4), type: 'vec4<f32>' },
    uSize: { value: new Float32Array(2), type: 'vec2<f32>' },
    uFrom: { value: new Float32Array(2), type: 'vec2<f32>' },
    uLimits: { value: new Float32Array(4), type: 'vec4<f32>' },
    uStep: { value: new Float32Array(2), type: 'vec2<f32>' },
    uShare: { value: 1, type: 'f32' },
    uRadius: { value: 1, type: 'f32' },
  });

// The textures of a size: the page drawn so far, and the two its copies are blurred in
interface Targets {
  width: number;
  height: number;
  page: RenderTarget;
  first: RenderTarget;
  second: RenderTarget;
}

// A step's quad, in a root of its own
interface Step {
  root: Container;
  shader: Shader;
  uniforms: StepUniforms;
}

// A box's pane: its instance, the mesh drawing it, and the root it is placed in
interface Pane {
  root: Container;
  mesh: QuadMesh;
  shader: Shader;
  data: Float32Array<ArrayBuffer>;
  words: Uint32Array;
  uniforms: StepUniforms;
}

/**
 * PageParts
 *
 * Usage:  the stage, and its layers with no depth of their own: `ground`, under every brick, drawn
 *         with the first part alone; `over`, over them all, with the last.
 */
export interface PageParts {
  stage: Container;
  ground: readonly Container[];
  over: readonly Container[];
}

/**
 * BoardBackdrop
 *
 * Usage:  draw() in the place of the renderer's own on a frame with a box whose background is blurred,
 *         rest() on the others, destroy() with the board.
 */
export class BoardBackdrop {
  private targets: Targets | undefined;
  private readonly corners = new Buffer({ data: CORNERS, usage: BufferUsage.VERTEX });
  private readonly quad = new Geometry({
    attributes: { aPosition: { buffer: this.corners, format: 'float32x2' } },
    indexBuffer: new Buffer({ data: TRIANGLES, usage: BufferUsage.INDEX }),
  });
  private readonly shrink = this.step(SHRINK_FRAGMENT);
  private readonly rows = this.step(BLUR_FRAGMENT);
  private readonly columns = this.step(BLUR_FRAGMENT);
  private readonly copy = this.step(COPY_FRAGMENT);
  private readonly panes: Pane[] = [];
  private readonly paneProgram = effectProgram(PANE_FRAGMENT, 'GLASS_PASS');
  // What was visible among the layers hidden for a part
  private readonly seen: boolean[] = [];
  private resting: number | undefined;

  constructor(
    private readonly gl: WebGLRenderer,
    private readonly kit: BricksKit,
  ) {}

  /** Whether its programs are compiled, and started when not: until then the boxes are drawn with
   * their fills alone. */
  get ready(): boolean {
    let ready = boardPrograms.ready(this.paneProgram);

    for (const { shader } of [this.shrink, this.rows, this.copy]) {
      ready = boardPrograms.ready(shader.glProgram) && ready;
    }

    return ready;
  }

  /**
   * draw
   *
   * Args:    parts: the page; glass: the boxes picked, at least one; view, viewport: what is shown
   * Purpose: the page drawn on the canvas, each box over its background blurred
   */
  draw(parts: PageParts, glass: GlassPicker, view: View, viewport: Viewport): void {
    window.clearTimeout(this.resting);
    this.resting = undefined;
    const targets = this.sized();
    const { page } = targets;
    let from = -Infinity;

    for (let i = 0; i < Math.min(glass.count, MAX_GLASS); i += 1) {
      const box = glass.picked[i];

      if (!box) {
        break;
      }

      if (box.rank !== from) {
        this.drawPart(parts, page, from, box.rank);
        from = box.rank;
      }

      this.drawPane(targets, i, box, view, viewport);
    }

    this.drawPart(parts, page, from, Infinity);
    boardClips.setDepths();
    this.run(
      this.copy,
      page.colorTexture,
      this.gl.view.renderTarget,
      0,
      0,
      targets.width,
      targets.height,
    );
  }

  /** A frame without a blurred background: the textures given back, unless one is back soon. */
  rest(): void {
    if (this.targets && this.resting === undefined) {
      this.resting = window.setTimeout(() => {
        this.resting = undefined;
        this.free();
      }, KEPT_MS);
    }
  }

  /** The textures, the quads and the panes given back. */
  destroy(): void {
    window.clearTimeout(this.resting);
    this.free();

    for (const { root, mesh } of this.panes) {
      mesh.geometry.getBuffer('aRect').destroy();
      root.destroy({ children: true });
    }

    for (const { root } of [this.shrink, this.rows, this.columns, this.copy]) {
      root.destroy({ children: true });
    }

    this.quad.destroy(true);
  }

  // What lies from a box's depth, the first included, up to the next one's, drawn over what was
  private drawPart(parts: PageParts, page: RenderTarget, from: number, to: number): void {
    const { stage, ground, over } = parts;
    const first = from === -Infinity;
    const last = to === Infinity;

    if (!first) {
      this.hide(ground, 0);
    }

    if (!last) {
      this.hide(over, ground.length);
    }

    // The nearer, the smaller the depth
    boardClips.setDepths(last ? undefined : depthBehind(to), first ? undefined : depthBehind(from));
    this.gl.render({
      container: stage,
      target: page,
      clear: first,
      clearColor: this.gl.background.colorRgba,
      flipY: true,
    });

    if (!first) {
      this.show(ground, 0);
    }

    if (!last) {
      this.show(over, ground.length);
    }
  }

  private hide(layers: readonly Container[], at: number): void {
    layers.forEach((layer, i) => {
      this.seen[at + i] = layer.visible;
      layer.visible = false;
    });
  }

  private show(layers: readonly Container[], at: number): void {
    layers.forEach((layer, i) => {
      layer.visible = this.seen[at + i] ?? true;
    });
  }

  // The page drawn so far around a box, blurred, laid back within its outline
  private drawPane(
    targets: Targets,
    index: number,
    box: Glass,
    view: View,
    viewport: Viewport,
  ): void {
    const { page, first, second, width, height } = targets;
    const ratio = this.gl.resolution;
    const radius = box.blur * ratio;
    let share = 1;

    while (share < MAX_SHARE && radius > share * REACH) {
      share *= 2;
    }

    // Its pixels and those its blur reads around, the canvas's first row at its bottom
    const left = Math.max(0, Math.floor(box.left * ratio - radius));
    const right = Math.min(width, Math.ceil(box.right * ratio + radius));
    const bottom = Math.max(0, Math.floor(height - box.bottom * ratio - radius));
    const top = Math.min(height, Math.ceil(height - box.top * ratio + radius));
    const columns = Math.ceil((right - left) / share);
    const rows = Math.ceil((top - bottom) / share);

    if (columns <= 0 || rows <= 0) {
      return;
    }

    const { shrink, rows: across, columns: down } = this;
    shrink.uniforms.uniforms.uShare = share;
    set(shrink.uniforms.uniforms.uFrom, left, bottom);
    set(shrink.uniforms.uniforms.uLimits, left + 0.5, bottom + 0.5, right - 0.5, top - 0.5);
    this.run(shrink, page.colorTexture, first, 0, 0, columns, rows);

    const reach = Math.min(radius / share, REACH);
    across.uniforms.uniforms.uRadius = reach;
    set(across.uniforms.uniforms.uLimits, 0.5, 0.5, columns - 0.5, rows - 0.5);
    set(across.uniforms.uniforms.uStep, 1, 0);
    down.uniforms.uniforms.uRadius = reach;
    set(down.uniforms.uniforms.uLimits, 0.5, 0.5, columns - 0.5, rows - 0.5);
    set(down.uniforms.uniforms.uStep, 0, 1);
    this.run(across, first.colorTexture, second, 0, 0, columns, rows);
    this.run(down, second.colorTexture, first, 0, 0, columns, rows);

    const pane = (this.panes[index] ??= this.pane(first.colorTexture));
    pane.words.set(wordsOf(box.data).subarray(box.at, box.at + EFFECT_WORDS));
    pane.mesh.geometry.getBuffer('aRect').update();
    const { uniforms } = pane.uniforms;
    uniforms.uShare = share;
    set(uniforms.uFrom, left, bottom);
    set(uniforms.uLimits, 0.5, 0.5, columns - 0.5, rows - 0.5);
    pane.uniforms.update();
    pane.shader.resources['uImage'] = first.colorTexture;
    pane.mesh.position.set(
      (box.originX - view.centerX) * view.scale + viewport.width / 2,
      (box.originY - view.centerY) * view.scale + viewport.height / 2,
    );
    pane.mesh.scale.set(view.scale);
    boardClips.setDepths();
    this.gl.render({ container: pane.root, target: page, clear: false, flipY: true });
  }

  // A step run: an image read, pixels of a target written
  private run(
    step: Step,
    image: TextureSource,
    target: RenderTarget,
    left: number,
    bottom: number,
    right: number,
    top: number,
  ): void {
    const { uniforms } = step.uniforms;
    set(uniforms.uTo, left, bottom, right, top);
    set(uniforms.uSize, target.pixelWidth, target.pixelHeight);
    step.uniforms.update();
    step.shader.resources['uImage'] = image;
    this.gl.render({ container: step.root, target, clear: false });
  }

  private step(fragment: string): Step {
    const uniforms = stepUniforms();
    const state = new State();
    state.blend = false;
    state.depthTest = false;
    state.depthMask = false;
    const shader = new Shader({
      glProgram: GlProgram.from({ vertex: QUAD_VERTEX, fragment }),
      resources: { uImage: Texture.WHITE.source, step: uniforms },
    });
    const root = new Container();
    root.addChild(new Mesh({ geometry: this.quad, shader, state }));

    return { root, shader, uniforms };
  }

  private pane(image: TextureSource): Pane {
    const data = new Float32Array(EFFECT_WORDS);
    const uniforms = stepUniforms();
    const state = State.for2d();
    state.depthTest = true;
    state.depthMask = false;
    const shader = new Shader({
      glProgram: this.paneProgram,
      resources: {
        uPalette: boardPaints.source,
        uStyles: boardStyles.source,
        ...clipResources(),
        uImage: image,
        pane: uniforms,
      },
    });
    const mesh = new Mesh({ geometry: liveGeometry(this.kit, data, 1, true), shader, state });
    const root = new Container();
    root.addChild(mesh);

    return { root, mesh, shader, data, words: new Uint32Array(data.buffer), uniforms };
  }

  // The textures at the canvas's size now
  private sized(): Targets {
    const { pixelWidth: width, pixelHeight: height, resolution } = this.gl.view.renderTarget;

    if (this.targets && (this.targets.width !== width || this.targets.height !== height)) {
      this.free();
    }

    const target = (depth: boolean): RenderTarget =>
      new RenderTarget({
        colorTextures: [
          new TextureSource({
            width: width / resolution,
            height: height / resolution,
            resolution,
            format: 'rgba8unorm',
            scaleMode: 'linear',
            addressMode: 'clamp-to-edge',
          }),
        ],
        depth,
      });

    this.targets ??= {
      width,
      height,
      page: target(true),
      first: target(false),
      second: target(false),
    };

    return this.targets;
  }

  private free(): void {
    const { targets } = this;

    if (!targets) {
      return;
    }

    this.targets = undefined;

    // Let go by the shaders that read them first
    for (const { shader } of [this.shrink, this.rows, this.columns, this.copy, ...this.panes]) {
      shader.resources['uImage'] = Texture.WHITE.source;
    }

    for (const target of [targets.page, targets.first, targets.second]) {
      target.colorTexture.destroy();
      target.destroy();
    }
  }
}

function set(into: Float32Array, ...values: number[]): void {
  into.set(values);
}

// A list of instances as words, made once for each list
const WORDS = new WeakMap<ArrayBuffer, Uint32Array>();

function wordsOf(data: Float32Array<ArrayBuffer>): Uint32Array {
  let words = WORDS.get(data.buffer);

  if (!words) {
    words = new Uint32Array(data.buffer);
    WORDS.set(data.buffer, words);
  }

  return words;
}
