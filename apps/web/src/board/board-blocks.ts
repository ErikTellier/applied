// A Database page's blocks drawn (docs/specs/database-editor.md, Front: Drawing; their look is
// docs/specs/database-tables.md's, items 1 to 4, 6 to 8 and 11): a table and an enum are each one
// brick whose text is its definition, skipped by the bricks' shader and drawn here whole from it,
// as workbench draws its database diagram: a white card with its soft shadow, a header band of
// the table's colour with a white icon, rows with no lines between them, each with its badge and
// its flags' pills, the timestamps on a faint band; and a group's tinted area and its tab. The
// texts over them are laid out by text-layout.ts from the same layout (table-blocks.ts); the icons
// are the icon layer's (board-icons.ts), drawn white. A row is a foreign key when a relation (an
// arrow of role 4) starts at its table from its column (the relation's `from`). The hovered row
// and the selected columns are set by the engine (setHoveredRow, setSelectedColumns) and drawn as
// a grey and an accent band. Zoomed out, the rows' texts become bars (under 50 %) and a block its
// header alone (under 20 %). The blocks are rounded boxes of one instance each, drawn in one
// instanced draw at their bricks' depths (depth.ts), so a brick over a table hides it as any brick
// would. A block's layout is made once a definition and width (table-blocks.ts) and kept by brick;
// the model is read again only when the blocks' bricks, the relations or the font change, the
// instances written again only when the model, the hovered row, the selected columns or the zoom's
// band change: a frame where nothing changed writes nothing, and a board with no block costs a
// scan of its drawn chunks' flags.
import { BRICK_COLORS, FRAME_TITLE_GAP } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { Buffer, BufferUsage, Container, Geometry, GlProgram, Mesh, Shader, State } from 'pixi.js';
import {
  BLOCK_BORDER,
  BLOCK_HEADER,
  FOOTER_ROW,
  FOOTER_BADGE_PADDING,
  FOOTER_HEIGHT,
  FOOTER_ICON,
  HEADER_ICON,
  ROW_PADDING,
  type BlockTextMeasure,
} from '../diagrams/database-layout.js';
import type { ArrowStore } from './arrows.js';
import type { BoardIcons } from './board-icons.js';
import { hasText, textAt } from './chunk-load.js';
import { depthRank, DEPTH_GLSL } from './depth.js';
import { COLOR_OFFSET, INSTANCE_BYTES } from './gpu-layout.js';
import { keyOf, type BakedChunk, type LiveLayer } from './live-layer.js';
import {
  ACCENT,
  BADGE_ICON,
  BADGE_KEY,
  BADGE_LINK,
  BADGE_NONE,
  BADGE_RADIUS,
  BADGE_SIZE,
  BADGE_UNIQUE,
  BAR_GREY,
  BAR_HEIGHT,
  BARS_BELOW,
  BLOCK_GROUP,
  BLOCK_TABLE,
  blockLayout,
  CARD_BORDER,
  CARD_FILL,
  CARD_LINE,
  CARD_RADIUS,
  ENUM_ICON,
  footerRowTop,
  FOREIGN_BADGE,
  GROUP_FONT,
  GROUP_LINE_TINT,
  GROUP_RADIUS,
  GROUP_TINT,
  HEADER_FONT,
  HEADER_ONLY_BELOW,
  HOVER_BAND,
  isBlockRole,
  isCardRole,
  KEY_ICON,
  LINK_ICON,
  MATERIALIZED_LINE,
  MUTED,
  PILL_HEIGHT,
  PILL_RADIUS,
  ROW_RADIUS,
  SELECTED_LINE_TINT,
  SELECTED_TINT,
  STAMP_TINT,
  TAB_PADDING,
  TAB_TINT,
  TABLE_ICON,
  tint,
  UNIQUE_BADGE,
  VIEW_LINE,
  type BlockLayout,
} from './table-blocks.js';
import { blockMeasure, LINE_HEIGHT_RATIO, titleGrowth, type Measure } from './text-layout.js';

/** The role of a Database page's relation, an arrow (diagrams/database.ts). */
const RELATION_ROLE = 4;

/** A block's instance: its box, its top and bottom corners, fill, line, line width, rank, shadow. */
const BLOCK_FLOATS = 12;
const BLOCK_BYTES = BLOCK_FLOATS * 4;

// A chunk's instance: its floats
const CHUNK_FLOATS = INSTANCE_BYTES / 4;

// The quad's corners (a unit square) and its two triangles
const QUAD_CORNERS = Float32Array.of(0, 0, 1, 0, 1, 1, 0, 1);
const QUAD_TRIANGLES = Uint16Array.of(0, 1, 2, 0, 2, 3);

// The text size of a group's name as a frame's title (diagrams/database.ts: M)
const GROUP_TITLE_SIZE = 1;

// The vertex shader: the block's box widened by a pixel, and by its shadow's reach for a card, at
// its rank's depth
const VERTEX = /* glsl */ `#version 300 es
in vec2 aPosition;
in vec4 aRect;
in vec2 aRadii;
in vec4 aFill;
in vec4 aLine;
in vec4 aMeta;

uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;

${DEPTH_GLSL}

// How far a card's shadow reaches past its box, in board units, as a note's
const float SHADOW_REACH = 20.0;

out vec2 vLocal;
flat out vec2 vHalf;
flat out vec2 vRadii;
flat out float vScale;
flat out vec4 vFill;
flat out vec4 vLine;
flat out float vLineWidth;
flat out float vShadow;
flat out float vDash;

void main() {
  mat3 model = uWorldTransformMatrix * uTransformMatrix;
  float scale = length(model[0].xy);
  vec2 centre = aRect.xy + aRect.zw * 0.5;
  float margin = 2.0 / scale + (aMeta.z > 0.5 ? 2.0 * SHADOW_REACH : 0.0);
  vec2 offset = (aPosition - 0.5) * (aRect.zw + margin);
  gl_Position = vec4(
    (uProjectionMatrix * model * vec3(centre + offset, 1.0)).xy,
    brickDepth(aMeta.y),
    1.0
  );
  vLocal = offset;
  vHalf = aRect.zw * 0.5;
  vRadii = aRadii;
  vScale = scale;
  vFill = aFill;
  vLine = aLine;
  vLineWidth = aMeta.x;
  vShadow = aMeta.z;
  vDash = aMeta.w;
}
`;

// The fragment shader, its colours premultiplied: the rounded box (its top and bottom corners
// rounded apart, a header's band square at its bottom), its line inside its edge, and a card's
// soft shadow below it, as a note's (board-bricks.ts)
const FRAGMENT = /* glsl */ `#version 300 es
in vec2 vLocal;
flat in vec2 vHalf;
flat in vec2 vRadii;
flat in float vScale;
flat in vec4 vFill;
flat in vec4 vLine;
flat in float vLineWidth;
flat in float vShadow;
flat in float vDash;

out vec4 finalColor;

// A dashed line's dash and period, in board units (a view's outline)
const float DASH = 6.0;
const float DASH_PERIOD = 10.0;

const vec3 SHADOW = vec3(29.0, 33.0, 40.0) / 255.0;

float box(vec2 p, vec2 h, float r) {
  r = min(r, min(h.x, h.y));
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

float shadowLayer(vec2 p, float offset, float blur, float opacity) {
  float d = box(p - vec2(0.0, offset), vHalf, vRadii.x);
  return opacity * (1.0 - smoothstep(-blur, blur, d));
}

void main() {
  // y points down: the top corners above the centre
  float d = box(vLocal, vHalf, vLocal.y < 0.0 ? vRadii.x : vRadii.y);
  float outer = clamp(0.5 - d * vScale, 0.0, 1.0);
  float inner = clamp(0.5 - (d + vLineWidth) * vScale, 0.0, 1.0);
  float shade = vShadow > 0.5
    ? shadowLayer(vLocal, 1.0, 2.0, 0.1) + shadowLayer(vLocal, 6.0, 14.0, 0.1)
    : 0.0;
  vec4 under = vec4(SHADOW * shade, shade);

  if (outer <= 0.0) {
    if (shade < 1.0 / 255.0) {
      discard;
    }

    finalColor = under;
    return;
  }

  vec4 fill = vec4(vFill.rgb * vFill.a, vFill.a);
  vec4 line = vec4(vLine.rgb * vLine.a, vLine.a);

  // Dashed: the line left out between dashes, along x on the long edges and y on the sides
  if (vDash > 0.5 && mod(vLocal.x + vLocal.y + 4096.0, DASH_PERIOD) > DASH) {
    line = fill;
  }

  vec4 edge = line + fill * (1.0 - line.a);
  vec4 body = mix(edge, fill, inner / outer) * outer;
  finalColor = body + under * (1.0 - body.a);
}
`;

// A block's brick read from a chunk or the live layer, kept between rebuilds: its key, role, box
// (from the live layer's origin), rank, colour and text; a table's or an enum's layout (undefined
// for a group, or a text that is not a definition); a group's name's width, as its tab's text is
// laid out
interface Brick {
  key: string;
  role: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rank: number;
  color: number;
  text: string;
  layout: BlockLayout | undefined;
  nameWidth: number;
}

// A block's layout kept by its brick, with what it was made from: so a rebuild (a drag elsewhere
// on the page, say) compares a text and a width rather than laying the block out again
interface KeptLayout {
  text: string;
  width: number;
  measure: BlockTextMeasure;
  layout: BlockLayout | undefined;
}

/**
 * BoardBlocks
 *
 * Usage:  the blocks' layer: `layer` goes in the stage with the bricks, after them; update() each
 *         frame, then hand icons() to the icon layer's update. setHoveredRow() and
 *         setSelectedColumns() say which rows the engine shows hovered and selected.
 */
export class BoardBlocks {
  readonly layer = new Container();
  private readonly mesh: Mesh<Geometry, Shader>;
  private data = new Float32Array(64 * BLOCK_FLOATS);
  private bytes = new Uint8Array(this.data.buffer);
  private count = 0;
  // The blocks' bricks, kept between rebuilds (their objects reused), and how many are in use
  private readonly bricks: Brick[] = [];
  private used = 0;
  private readonly layouts = new Map<string, KeptLayout>();
  // The icons the blocks draw: name, x, y, side, rank
  private iconNames: string[] = [];
  private iconPlaces = new Float32Array(64 * 4);
  private iconCount = 0;
  // What the model and the instances were built from
  private dataStamp = Number.NaN;
  private drawStamp = Number.NaN;
  private marksDrawn = -1;
  private readonly buffers = new WeakMap<ArrayBuffer, number>();
  private nextBuffer = 1;
  // The foreign keys: the columns' ids relations start from, by their table's key
  private readonly foreign = new Map<string, Set<number>>();
  private foreignHash = Number.NaN;
  // The texts decoded from each chunk, by brick, so a rebuild reads no UTF-8 again
  private readonly decoded = new WeakMap<ArrayBuffer, Map<number, string>>();
  // The row hovered and the columns selected, as the engine set them; `marks` grows with each
  // change, so the instances are written again
  private hoveredKey: string | undefined;
  private hoveredId = 0;
  private selectedKey: string | undefined;
  private readonly selectedIds = new Set<number>();
  private marks = 0;
  // The blocks faded by a focus or a path, by key (undefined: none), and their veils: white boxes
  // drawn over each one's card and texts, in `veilLayer` (docs/specs/database-detail-levels.md)
  private faded: ReadonlySet<string> | undefined;
  /** The veils' layer: goes in the stage after the texts, before the arrows. */
  readonly veilLayer = new Container();
  private readonly veilMesh: Mesh<Geometry, Shader>;
  private veilData = new Float32Array(16 * BLOCK_FLOATS);
  private veilBytes = new Uint8Array(this.veilData.buffer);
  private veilCount = 0;

  constructor() {
    this.mesh = makeMesh(this.data);
    this.layer.addChild(this.mesh);
    this.veilMesh = makeMesh(this.veilData, false);
    this.veilLayer.addChild(this.veilMesh);
  }

  /**
   * setFaded
   *
   * Args:    keys: the tables', enums' and groups' keys drawn faded (every key a brick goes by),
   *          undefined for none
   * Returns: whether it changed (the caller asks for a frame)
   * Purpose: a focus or a path (docs/specs/database-detail-levels.md, items 9 and 11): a white
   * veil over each faded block, its card, rows, icons and texts, under the bricks over it
   */
  setFaded(keys: ReadonlySet<string> | undefined): boolean {
    const next = keys && keys.size > 0 ? keys : undefined;

    if (next === this.faded) {
      return false;
    }

    this.faded = next;
    this.marks += 1;
    return true;
  }

  /** The blocks drawn on the last frame. */
  get drawn(): number {
    return this.count;
  }

  /**
   * setHoveredRow
   *
   * Args:    table: the key of the table (or enum) whose row is hovered, undefined for none;
   *          id: the row's column id (an enum's value: its place + 1)
   * Returns: whether it changed (the caller asks for a frame)
   * Purpose: the row drawn on a grey band, as workbench's hovered row
   */
  setHoveredRow(table: string | undefined, id = 0): boolean {
    const shown = table === undefined ? 0 : id;

    if (table === this.hoveredKey && shown === this.hoveredId) {
      return false;
    }

    this.hoveredKey = table;
    this.hoveredId = shown;
    this.marks += 1;
    return true;
  }

  /**
   * setSelectedColumns
   *
   * Args:    table: the key of the table whose columns are selected, undefined for none; ids:
   *          the columns' ids (none: no band, the table itself being selected)
   * Returns: whether it changed (the caller asks for a frame)
   * Purpose: the selected columns drawn on an accent band (docs/specs/database-editor.md, item 8)
   */
  setSelectedColumns(table: string | undefined, ids: readonly number[] = []): boolean {
    const key = table === undefined || ids.length === 0 ? undefined : table;
    let same =
      key === this.selectedKey && (key === undefined || ids.length === this.selectedIds.size);

    if (same && key !== undefined) {
      for (const id of ids) {
        if (!this.selectedIds.has(id)) {
          same = false;
          break;
        }
      }
    }

    if (same) {
      return false;
    }

    this.selectedKey = key;
    this.selectedIds.clear();

    if (key !== undefined) {
      for (const id of ids) {
        this.selectedIds.add(id);
      }
    }

    this.marks += 1;
    return true;
  }

  /**
   * update
   *
   * Args:
   *   - squares: the chunks drawn this frame as squares
   *   - live:    the live layer (its chunks, its bricks; its origin is the layer's)
   *   - arrows:  the page's arrows, the relations among them making foreign keys
   *   - scale:   the view's, screen pixels a board unit
   *   - measure: the font's widths, once loaded (no block is laid out before: its card and header
   *              are drawn alone)
   *
   * Returns: the draws made: one when some block is drawn, else none
   */
  update(
    squares: readonly { cx: number; cy: number }[],
    live: LiveLayer,
    arrows: ArrowStore,
    scale: number,
    measure: Measure | undefined,
  ): number {
    const stamp = this.stampOf(squares, live, arrows, measure !== undefined);

    if (stamp === 0 && this.used === 0 && this.dataStamp === 0) {
      return 0;
    }

    if (stamp !== this.dataStamp) {
      this.dataStamp = stamp;
      this.build(squares, live, measure === undefined ? undefined : blockMeasure(measure));
      this.drawStamp = Number.NaN;
    }

    // The instances depend on the zoom's band, a group's tab growth, the hovered row and the
    // selected columns
    const band = scale < HEADER_ONLY_BELOW ? 2 : scale < BARS_BELOW ? 1 : 0;
    const growth = Math.round(titleGrowth(GROUP_TITLE_SIZE, scale) * 100);
    const draw = band * 100_000 + growth;

    if (draw !== this.drawStamp || this.marks !== this.marksDrawn) {
      this.drawStamp = draw;
      this.marksDrawn = this.marks;
      this.emit(band, growth / 100);
      this.send();
    }

    return this.count > 0 ? 1 : 0;
  }

  /**
   * icons
   *
   * Args:    sink: the icon layer, within its update()
   * Purpose: the blocks' icons (a header's, a badge's key or link) drawn white this frame
   */
  icons(sink: BoardIcons): void {
    for (let n = 0; n < this.iconCount; n += 1) {
      const at = n * 4;
      sink.blockIcon(
        this.iconNames[n] ?? TABLE_ICON,
        this.iconPlaces[at] ?? 0,
        this.iconPlaces[at + 1] ?? 0,
        this.iconPlaces[at + 2] ?? 0,
        this.iconPlaces[at + 3] ?? 0,
      );
    }
  }

  /**
   * destroy
   *
   * Purpose: the buffers given back to the GPU
   */
  destroy(): void {
    this.layer.destroy({ children: true });
    this.veilLayer.destroy({ children: true });
  }

  // A number that changes when what the model is built from does: the drawn chunks holding
  // roles (each buffer by its own number), the live layer's edits and origin, the relations and
  // whether the font is in; 0 when no block's brick is drawn
  private stampOf(
    squares: readonly { cx: number; cy: number }[],
    live: LiveLayer,
    arrows: ArrowStore,
    font: boolean,
  ): number {
    let hash = 0;
    let roles = false;

    for (const { cx, cy } of squares) {
      const chunk = live.chunkAt(cx, cy);

      if (!chunk?.roles) {
        continue;
      }

      roles = true;
      let id = this.buffers.get(chunk.instances);

      if (id === undefined) {
        id = this.nextBuffer++;
        this.buffers.set(chunk.instances, id);
      }

      hash = (Math.imul(hash, 31) + id) | 0;
    }

    for (const brick of live.drawn) {
      if (brick.fields && isBlockRole(brick.fields.role)) {
        roles = true;
        break;
      }
    }

    if (!roles) {
      return 0;
    }

    const starts = arrows.startsHash(RELATION_ROLE);

    if (starts !== this.foreignHash) {
      this.foreignHash = starts;
      arrows.relationColumns(RELATION_ROLE, this.foreign);
    }

    hash = (Math.imul(hash, 31) + live.edits) | 0;
    hash = (Math.imul(hash, 31) + Math.round(live.origin.x)) | 0;
    hash = (Math.imul(hash, 31) + Math.round(live.origin.y)) | 0;
    hash = (Math.imul(hash, 31) + starts) | 0;

    // Never 0, which says no role is drawn; the font's arrival changes it
    return (Math.imul(hash, 4) + (font ? 2 : 0)) | 1;
  }

  // The model built again: the blocks' bricks read, each table and enum given its layout
  private build(
    squares: readonly { cx: number; cy: number }[],
    live: LiveLayer,
    measure: BlockTextMeasure | undefined,
  ): void {
    this.used = 0;
    const origin = live.origin;

    for (const { cx, cy } of squares) {
      const chunk = live.chunkAt(cx, cy);

      if (chunk?.roles) {
        this.readChunk(chunk, chunk.roles, origin);
      }
    }

    for (const brick of live.drawn) {
      const fields = brick.fields;

      if (!fields || !isBlockRole(fields.role)) {
        continue;
      }

      this.take(
        brick.key,
        fields.role,
        fields.x - origin.x,
        fields.y - origin.y,
        fields.width,
        fields.height,
        depthRank(brick.rank, true),
        fields.color,
        fields.text,
      );
    }

    this.layOut(measure);
  }

  // A chunk's blocks' bricks read, those the live layer hides (their width 0) left
  private readChunk(chunk: BakedChunk, roles: Uint8Array, origin: { x: number; y: number }): void {
    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);
    const chunkX = chunk.cx * CHUNK_SIZE - origin.x;
    const chunkY = chunk.cy * CHUNK_SIZE - origin.y;
    let texts = this.decoded.get(chunk.instances);

    if (!texts) {
      texts = new Map();
      this.decoded.set(chunk.instances, texts);
    }

    for (let i = 0; i < roles.length; i += 1) {
      const role = roles[i] ?? 0;

      if (!isBlockRole(role)) {
        continue;
      }

      const at = i * CHUNK_FLOATS;
      const width = floats[at + 2] ?? 0;

      if (width === 0) {
        continue;
      }

      let text = texts.get(i);

      if (text === undefined) {
        text = hasText(chunk.texts, i) ? textAt(chunk.texts, i) : '';
        texts.set(i, text);
      }

      this.take(
        keyOf(chunk.ids[i] ?? 0),
        role,
        chunkX + (floats[at] ?? 0),
        chunkY + (floats[at + 1] ?? 0),
        width,
        floats[at + 3] ?? 0,
        // A block is ranked in the frames' band, behind the bricks that are not frames
        depthRank(chunk.order[i] ?? 0, true),
        bytes[at * 4 + COLOR_OFFSET] ?? 0,
        text,
      );
    }
  }

  // A block's brick kept, in an object reused from the last build
  private take(
    key: string,
    role: number,
    x: number,
    y: number,
    width: number,
    height: number,
    rank: number,
    color: number,
    text: string,
  ): void {
    let brick = this.bricks[this.used];

    if (!brick) {
      brick = {
        key,
        role,
        x,
        y,
        width,
        height,
        rank,
        color,
        text,
        layout: undefined,
        nameWidth: 0,
      };
      this.bricks.push(brick);
    } else {
      brick.key = key;
      brick.role = role;
      brick.x = x;
      brick.y = y;
      brick.width = width;
      brick.height = height;
      brick.rank = rank;
      brick.color = color;
      brick.text = text;
      brick.layout = undefined;
      brick.nameWidth = 0;
    }

    this.used += 1;
  }

  // Each table and enum given its layout, kept by its brick while its text and width stay; a
  // group its name's width. The layouts of bricks gone are let go once they outnumber those in use.
  private layOut(measure: BlockTextMeasure | undefined): void {
    if (!measure) {
      return;
    }

    for (let b = 0; b < this.used; b += 1) {
      const brick = this.bricks[b];

      if (!brick) {
        continue;
      }

      if (brick.role === BLOCK_GROUP) {
        brick.nameWidth = measure(brick.text.trim(), 'header') * (GROUP_FONT / HEADER_FONT);
        continue;
      }

      const kept = this.layouts.get(brick.key);

      if (kept?.text === brick.text && kept.width === brick.width && kept.measure === measure) {
        brick.layout = kept.layout;
        continue;
      }

      const layout = blockLayout(brick.role, brick.text, brick.width, measure);
      this.layouts.set(brick.key, { text: brick.text, width: brick.width, measure, layout });
      brick.layout = layout;
    }

    if (this.layouts.size > 2 * this.used + 64) {
      const inUse = new Set<string>();

      for (let b = 0; b < this.used; b += 1) {
        inUse.add(this.bricks[b]?.key ?? '');
      }

      for (const key of this.layouts.keys()) {
        if (!inUse.has(key)) {
          this.layouts.delete(key);
        }
      }
    }
  }

  // The instances and icons written from the model, for the zoom's band (0 all, 1 bars, 2 the
  // headers alone) and a group's tab growth: the groups first, under the tables
  private emit(band: number, growth: number): void {
    this.count = 0;
    this.iconCount = 0;
    const bricks = this.bricks;

    for (let b = 0; b < this.used; b += 1) {
      const group = bricks[b];

      if (group?.role === BLOCK_GROUP) {
        this.group(group, growth);
      }
    }

    for (let b = 0; b < this.used; b += 1) {
      const card = bricks[b];

      if (card && isCardRole(card.role)) {
        this.card(card, band);
      }
    }

    this.veils(band);
  }

  // The veils over the faded blocks, written in the veils' buffer: each one's box, at the depth of
  // its texts (half a rank in front of it), so it covers them and the bricks above still cover it
  private veils(band: number): void {
    const faded = this.faded;
    const main = { data: this.data, bytes: this.bytes, count: this.count };
    this.data = this.veilData;
    this.bytes = this.veilBytes;
    this.count = 0;

    if (faded) {
      for (let b = 0; b < this.used; b += 1) {
        const brick = this.bricks[b];

        if (!brick || !faded.has(brick.key)) {
          continue;
        }

        const card = isCardRole(brick.role);
        const rows = brick.layout?.rows.length ?? 0;
        const height =
          card && (band === 2 || rows === 0)
            ? Math.min(BLOCK_BORDER * 2 + BLOCK_HEADER, brick.height)
            : brick.height;
        const radius = card ? CARD_RADIUS : GROUP_RADIUS;
        this.box(
          brick.x,
          brick.y,
          brick.width,
          height,
          radius,
          radius,
          VEIL_COLOR,
          0,
          0,
          brick.rank + 0.5,
          false,
          false,
          VEIL_ALPHA,
        );
      }
    }

    this.veilData = this.data;
    this.veilBytes = this.bytes;
    this.veilCount = this.count;
    this.data = main.data;
    this.bytes = main.bytes;
    this.count = main.count;
  }

  // A group: its tinted area and line, its tab above its top-left corner holding its name (laid
  // out by text-layout.ts's layoutGroupTab, grown as a frame's title)
  private group(group: Brick, growth: number): void {
    const color = BRICK_COLORS[group.color] ?? BRICK_COLORS[7];
    this.box(
      group.x,
      group.y,
      group.width,
      group.height,
      GROUP_RADIUS,
      GROUP_RADIUS,
      tint(color, GROUP_TINT),
      tint(color, GROUP_LINE_TINT),
      1,
      group.rank,
      false,
    );

    if (group.nameWidth <= 0) {
      return;
    }

    // The tab as wide as the name and its padding, grown as the title is
    const line = GROUP_FONT * LINE_HEIGHT_RATIO;
    const width = Math.min((TAB_PADDING * 2 + group.nameWidth) * growth, group.width);
    const height = (line + 4) * growth + FRAME_TITLE_GAP;
    this.box(
      group.x,
      group.y - height,
      width,
      height + GROUP_RADIUS,
      6,
      0,
      tint(color, TAB_TINT),
      0,
      0,
      group.rank,
      false,
    );
  }

  // A table or an enum: its card, its header band and icon, its rows' bands, badges, pills and
  // bars; its header alone far out
  private card(card: Brick, band: number): void {
    const layout = card.layout;
    const color = BRICK_COLORS[card.color] ?? BRICK_COLORS[2];
    const headerOnly = band === 2;
    // A footer (docs/specs/database-indexes.md) or a band of badges counts as rows
    const rows = (layout?.rows.length ?? 0) + (layout?.footer || layout?.band ? 1 : 0);
    // The card hugs its header far out, or when it has no row
    const height = headerOnly || rows === 0 ? BLOCK_BORDER * 2 + BLOCK_HEADER : card.height;
    // A view's outline in its colour, dashed; a materialized view's solid and heavier
    // (docs/specs/database-schemas-views.md, items 8 and 13)
    const view = layout?.view;
    this.box(
      card.x,
      card.y,
      card.width,
      Math.min(height, card.height),
      CARD_RADIUS,
      CARD_RADIUS,
      CARD_FILL,
      view === undefined ? CARD_LINE : color,
      view === undefined ? CARD_BORDER : view === 'view' ? VIEW_LINE : MATERIALIZED_LINE,
      card.rank,
      true,
      view === 'view',
    );
    const last = headerOnly || rows === 0;
    this.box(
      card.x + BLOCK_BORDER,
      card.y + BLOCK_BORDER,
      card.width - 2 * BLOCK_BORDER,
      Math.min(BLOCK_HEADER, card.height - 2 * BLOCK_BORDER),
      CARD_RADIUS - BLOCK_BORDER,
      last ? CARD_RADIUS - BLOCK_BORDER : 0,
      color,
      0,
      0,
      card.rank,
      false,
    );
    this.icon(
      layout?.icon ?? (card.role === BLOCK_TABLE ? TABLE_ICON : ENUM_ICON),
      card.x + (layout?.header.iconX ?? BLOCK_BORDER + 16),
      card.y + BLOCK_BORDER + (BLOCK_HEADER - HEADER_ICON) / 2,
      HEADER_ICON,
      card.rank,
    );

    // The count of the rows its level hides: a white pill at the header's right, its label in
    // the table's colour (docs/specs/database-detail-levels.md, item 2)
    if (layout?.hidden) {
      this.box(
        card.x + layout.hidden.x,
        card.y + BLOCK_BORDER + (BLOCK_HEADER - PILL_HEIGHT) / 2,
        layout.hidden.width,
        PILL_HEIGHT,
        PILL_RADIUS,
        PILL_RADIUS,
        0xffffff,
        0,
        0,
        card.rank,
        false,
      );
    }

    if (headerOnly || !layout) {
      return;
    }

    // A routine's language, a pill on its header, darker than the header's colour
    if (layout.pill) {
      this.box(
        card.x + layout.pill.x,
        card.y + BLOCK_BORDER + (BLOCK_HEADER - PILL_HEIGHT) / 2,
        layout.pill.width,
        PILL_HEIGHT,
        PILL_RADIUS,
        PILL_RADIUS,
        shade(color, HEADER_PILL_SHADE),
        0,
        0,
        card.rank,
        false,
      );
    }

    // A table's band of badges (docs/specs/database-routines.md, item 14), above its folded
    // footer when it has one (docs/specs/database-indexes.md)
    const footer = layout.band;

    if (footer) {
      this.badgeBand(card, footer.top, color, layout.footer === undefined);

      for (const badge of footer.badges) {
        const middle = card.y + footer.top + FOOTER_HEIGHT / 2;
        this.box(
          card.x + badge.x,
          middle - PILL_HEIGHT / 2,
          badge.width,
          PILL_HEIGHT,
          PILL_RADIUS,
          PILL_RADIUS,
          MUTED,
          0,
          0,
          card.rank,
          false,
        );
        this.icon(
          badge.icon,
          card.x + badge.x + FOOTER_BADGE_PADDING,
          middle - FOOTER_ICON / 2,
          FOOTER_ICON,
          card.rank,
        );
      }
    }

    // The timestamps' band and the line above it
    const firstStamp = layout.rows[layout.stamps];

    if (firstStamp) {
      const top = card.y + firstStamp.top - 1;
      const bottom = card.y + (footer ? footer.top : card.height - BLOCK_BORDER);
      this.box(
        card.x + BLOCK_BORDER,
        top,
        card.width - 2 * BLOCK_BORDER,
        bottom - top,
        0,
        // Square above a footer, which rounds the card's corners
        footer ? 0 : CARD_RADIUS - BLOCK_BORDER,
        tint(color, STAMP_TINT),
        0,
        0,
        card.rank,
        false,
      );
      this.box(
        card.x + BLOCK_BORDER,
        top,
        card.width - 2 * BLOCK_BORDER,
        1,
        0,
        0,
        CARD_LINE,
        0,
        0,
        card.rank,
        false,
      );
    }

    const foreign = this.foreign.get(card.key);
    const hovered = this.hoveredKey === card.key ? this.hoveredId : 0;
    const selected = this.selectedKey === card.key;

    for (const row of layout.rows) {
      const x = card.x + layout.rowX;
      const y = card.y + row.top;
      const parts = row.parts;
      const middle = y + layout.rowHeight / 2;

      // The selected columns' accent band, else the hovered row's grey one
      if (selected && this.selectedIds.has(row.id)) {
        this.box(
          x,
          y,
          layout.rowWidth,
          layout.rowHeight,
          ROW_RADIUS,
          ROW_RADIUS,
          tint(ACCENT, SELECTED_TINT),
          tint(ACCENT, SELECTED_LINE_TINT),
          1,
          card.rank,
          false,
        );
      } else if (row.id === hovered) {
        this.box(
          x,
          y,
          layout.rowWidth,
          layout.rowHeight,
          ROW_RADIUS,
          ROW_RADIUS,
          HOVER_BAND,
          0,
          0,
          card.rank,
          false,
        );
      }

      const badge =
        parts.badge === BADGE_KEY
          ? BADGE_KEY
          : parts.badge === BADGE_UNIQUE
            ? BADGE_UNIQUE
            : parts.badge === BADGE_LINK
              ? BADGE_LINK
              : foreign?.has(row.id) === true && !layout.enumeration
                ? BADGE_LINK
                : BADGE_NONE;
      this.badge(badge, x, middle, color, card.rank);

      for (const pill of parts.pills) {
        this.box(
          x + pill.x,
          middle - PILL_HEIGHT / 2,
          pill.width,
          PILL_HEIGHT,
          PILL_RADIUS,
          PILL_RADIUS,
          MUTED,
          0,
          0,
          card.rank,
          false,
        );
      }

      if (band === 1) {
        this.bars(x, middle, parts.nameX, parts.nameWidth, BAR_GREY, card.rank);
        this.bars(
          x,
          middle,
          parts.typeX,
          parts.typeWidth,
          parts.enumType ? tint(color, 0.4) : BAR_GREY,
          card.rank,
        );
      }
    }

    this.footer(card, band);
  }

  // A table's folded footer (docs/specs/database-indexes.md, item 11): its line across the card,
  // its glyph on a grey badge and, zoomed out, its summary's bar (its text is text-layout.ts's)
  private footer(card: Brick, band: number): void {
    const footer = card.layout?.footer;

    if (!footer) {
      return;
    }

    this.box(
      card.x + BLOCK_BORDER,
      card.y + footer.top,
      card.width - 2 * BLOCK_BORDER,
      1,
      0,
      0,
      CARD_LINE,
      0,
      0,
      card.rank,
      false,
    );
    const x = card.x + (card.layout?.rowX ?? 0);
    const middle = card.y + footerRowTop(footer, 0) + FOOTER_ROW / 2;
    this.box(
      x + ROW_PADDING,
      middle - BADGE_SIZE / 2,
      BADGE_SIZE,
      BADGE_SIZE,
      BADGE_RADIUS,
      BADGE_RADIUS,
      UNIQUE_BADGE,
      0,
      0,
      card.rank,
      false,
    );
    this.icon(
      footer.icon,
      x + ROW_PADDING + (BADGE_SIZE - BADGE_ICON) / 2,
      middle - BADGE_ICON / 2,
      BADGE_ICON,
      card.rank,
    );

    if (band === 1) {
      this.bars(x, middle, footer.summaryX, footer.summaryWidth, BAR_GREY, card.rank);
    }
  }

  // A table's band of badges and the line above it: to the card's rounded bottom when it ends the
  // card, else FOOTER_HEIGHT high and square, the folded footer under it
  private badgeBand(card: Brick, top: number, color: number, last: boolean): void {
    const y = card.y + top;
    const height = last ? card.height - top - BLOCK_BORDER : FOOTER_HEIGHT;
    this.box(
      card.x + BLOCK_BORDER,
      y,
      card.width - 2 * BLOCK_BORDER,
      height,
      0,
      last ? CARD_RADIUS - BLOCK_BORDER : 0,
      tint(color, STAMP_TINT),
      0,
      0,
      card.rank,
      false,
    );
    this.box(
      card.x + BLOCK_BORDER,
      y,
      card.width - 2 * BLOCK_BORDER,
      1,
      0,
      0,
      CARD_LINE,
      0,
      0,
      card.rank,
      false,
    );
  }

  // A row's badge and its glyph: a key on the table's colour, a link on grey, a U's ground
  private badge(badge: number, rowX: number, middle: number, color: number, rank: number): void {
    if (badge === BADGE_NONE) {
      return;
    }

    const x = rowX + ROW_PADDING;
    this.box(
      x,
      middle - BADGE_SIZE / 2,
      BADGE_SIZE,
      BADGE_SIZE,
      BADGE_RADIUS,
      BADGE_RADIUS,
      badge === BADGE_KEY ? color : badge === BADGE_LINK ? FOREIGN_BADGE : UNIQUE_BADGE,
      0,
      0,
      rank,
      false,
    );

    if (badge !== BADGE_UNIQUE) {
      this.icon(
        badge === BADGE_KEY ? KEY_ICON : LINK_ICON,
        x + (BADGE_SIZE - BADGE_ICON) / 2,
        middle - BADGE_ICON / 2,
        BADGE_ICON,
        rank,
      );
    }
  }

  // A text's bar when zoomed out: as wide as the text, at its place
  private bars(
    rowX: number,
    middle: number,
    x: number,
    width: number,
    fill: number,
    rank: number,
  ): void {
    if (width <= 0) {
      return;
    }

    const radius = BAR_HEIGHT / 2;
    this.box(rowX + x, middle - radius, width, BAR_HEIGHT, radius, radius, fill, 0, 0, rank, false);
  }

  // A rounded box written: its corners at the top and at the bottom, its fill and line
  // (0xRRGGBB; a line of width 0 for none), its rank, whether it casts the card's shadow, whether
  // its line is dashed, and its fill's alpha (opaque unless a veil)
  private box(
    x: number,
    y: number,
    width: number,
    height: number,
    top: number,
    bottom: number,
    fill: number,
    line: number,
    lineWidth: number,
    rank: number,
    shadow: boolean,
    dashed = false,
    alpha = 255,
  ): void {
    if ((this.count + 1) * BLOCK_FLOATS > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
      this.bytes = new Uint8Array(grown.buffer);
    }

    const at = this.count * BLOCK_FLOATS;
    const data = this.data;
    data[at] = x;
    data[at + 1] = y;
    data[at + 2] = width;
    data[at + 3] = height;
    data[at + 4] = top;
    data[at + 5] = bottom;
    writeColor(this.bytes, (at + 6) * 4, fill, alpha);
    writeColor(this.bytes, (at + 7) * 4, line, lineWidth > 0 ? 255 : 0);
    data[at + 8] = lineWidth;
    data[at + 9] = rank;
    data[at + 10] = shadow ? 1 : 0;
    data[at + 11] = dashed ? 1 : 0;
    this.count += 1;
  }

  // An icon kept for the icon layer, white, over its block
  private icon(name: string, x: number, y: number, side: number, rank: number): void {
    if ((this.iconCount + 1) * 4 > this.iconPlaces.length) {
      const grown = new Float32Array(this.iconPlaces.length * 2);
      grown.set(this.iconPlaces);
      this.iconPlaces = grown;
    }

    const at = this.iconCount * 4;
    this.iconNames[this.iconCount] = name;
    this.iconPlaces[at] = x;
    this.iconPlaces[at + 1] = y;
    this.iconPlaces[at + 2] = side;
    // Half a rank in front of the card, as its texts: the card, its band and badges are all at
    // the brick's own depth, which an icon at that depth would not pass
    this.iconPlaces[at + 3] = rank + 0.5;
    this.iconCount += 1;
  }

  // The instances sent to the GPU
  private send(): void {
    const buffer = this.mesh.geometry.getBuffer('aRect');

    if (buffer.data !== this.data) {
      buffer.data = this.data;
    } else {
      buffer.update();
    }

    this.mesh.geometry.instanceCount = this.count;
    this.mesh.renderable = this.count > 0;

    const veils = this.veilMesh.geometry.getBuffer('aRect');

    if (veils.data !== this.veilData) {
      veils.data = this.veilData;
    } else if (this.veilCount > 0) {
      veils.update();
    }

    this.veilMesh.geometry.instanceCount = this.veilCount;
    this.veilMesh.renderable = this.veilCount > 0;
  }
}

// A colour mixed with black, `share` of it kept: a header's pill, darker than its band
function shade(color: number, share: number): number {
  const mix = (shift: number): number => Math.round(((color >>> shift) & 0xff) * share) << shift;

  return mix(16) | mix(8) | mix(0);
}

/** The share of a header's colour its language pill keeps (the rest black). */
const HEADER_PILL_SHADE = 0.7;

// A faded block's veil: white, at this share (its block seen at about a quarter)
const VEIL_COLOR = 0xffffff;
const VEIL_ALPHA = 190;

// A colour written as four bytes, red first
function writeColor(bytes: Uint8Array, at: number, color: number, alpha: number): void {
  bytes[at] = (color >>> 16) & 0xff;
  bytes[at + 1] = (color >>> 8) & 0xff;
  bytes[at + 2] = color & 0xff;
  bytes[at + 3] = alpha;
}

// The blocks' mesh: one quad instanced a block, tested and written in the depth buffer as a brick
// (a veil's tested only: docs/specs/database-detail-levels.md)
function makeMesh(data: Float32Array, writesDepth = true): Mesh<Geometry, Shader> {
  const buffer = new Buffer({ data, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
  const instanced = (format: 'float32x4' | 'float32x2' | 'unorm8x4', offset: number) => ({
    buffer,
    format,
    stride: BLOCK_BYTES,
    offset,
    instance: true,
  });
  const geometry = new Geometry({
    attributes: {
      aPosition: {
        buffer: new Buffer({ data: QUAD_CORNERS, usage: BufferUsage.VERTEX }),
        format: 'float32x2',
      },
      aRect: instanced('float32x4', 0),
      aRadii: instanced('float32x2', 16),
      aFill: instanced('unorm8x4', 24),
      aLine: instanced('unorm8x4', 28),
      aMeta: instanced('float32x4', 32),
    },
    indexBuffer: new Buffer({ data: QUAD_TRIANGLES, usage: BufferUsage.INDEX }),
    instanceCount: 0,
  });
  const shader = new Shader({ glProgram: GlProgram.from({ vertex: VERTEX, fragment: FRAGMENT }) });
  const state = State.for2d();
  state.depthTest = true;
  state.depthMask = writesDepth;
  const mesh = new Mesh({ geometry, shader, state });
  mesh.renderable = false;

  return mesh;
}
