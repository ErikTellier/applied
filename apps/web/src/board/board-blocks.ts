// A Database page's blocks drawn (docs/specs/database-tables.md, items 1 to 4, 6 to 8 and 11): the
// bricks of a role (a table's frame, its header and rows, an enum, a table group) are skipped by
// the bricks' shader and drawn here instead, as workbench draws its database diagram: a white card
// with its soft shadow, a header band of the table's colour with a white icon, rows with no lines
// between them, each with its badge and its flags' pills, the timestamps on a faint band, a
// group's tinted area and its tab. The texts over them are laid out by text-layout.ts from the
// same places (table-blocks.ts); the icons are the icon layer's (board-icons.ts), drawn white.
// Zoomed out, the rows' texts become bars (under 50 %) and a table its header alone (under 20 %).
// The blocks are rounded boxes of one instance each, drawn in one instanced draw at their bricks'
// depths (depth.ts), so a brick over a table hides it as any brick would. The model (which rows
// a table holds, their parts, which are foreign keys) is built again only when the role bricks,
// the relations or the font change; the instances only when the model, the hovered row or the
// zoom's band change: a frame where nothing changed writes nothing, and a board with no role
// costs a scan of its drawn chunks' flags.
import { BRICK_COLORS, FRAME_TITLE_GAP } from '@applied/contracts/brick';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { Buffer, BufferUsage, Container, Geometry, GlProgram, Mesh, Shader, State } from 'pixi.js';
import type { ArrowStore } from './arrows.js';
import type { BoardIcons } from './board-icons.js';
import { hasText, textAt } from './chunk-load.js';
import { depthRank, DEPTH_GLSL } from './depth.js';
import { COLOR_OFFSET, INSTANCE_BYTES } from './gpu-layout.js';
import { keyOf, type BakedChunk, type LiveLayer } from './live-layer.js';
import {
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
  BLOCK_COLUMN,
  BLOCK_ENUM,
  BLOCK_ENUM_VALUE,
  BLOCK_GROUP,
  BLOCK_TABLE,
  BLOCK_TABLE_NAME,
  CARD_BORDER,
  CARD_FILL,
  CARD_LINE,
  CARD_RADIUS,
  columnParts,
  ENUM_ICON,
  FOREIGN_BADGE,
  GROUP_FONT,
  GROUP_LINE_TINT,
  GROUP_RADIUS,
  GROUP_TINT,
  HEADER_ICON,
  HEADER_BAND,
  HEADER_ONLY_BELOW,
  headerInset,
  ROW_DRAWN,
  HEADER_PADDING,
  HOVER_BAND,
  isBlockRole,
  KEY_ICON,
  LINK_ICON,
  MUTED,
  PILL_HEIGHT,
  PILL_RADIUS,
  ROW_PADDING,
  ROW_RADIUS,
  STAMP_TINT,
  TAB_PADDING,
  TAB_TINT,
  TABLE_ICON,
  tint,
  UNIQUE_BADGE,
  type BlockMeasure,
  type ColumnParts,
} from './table-blocks.js';
import { LINE_HEIGHT_RATIO, titleGrowth } from './text-layout.js';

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

out vec4 finalColor;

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
  vec4 edge = line + fill * (1.0 - line.a);
  vec4 body = mix(edge, fill, inner / outer) * outer;
  finalColor = body + under * (1.0 - body.a);
}
`;

// A role brick read from a chunk or the live layer, kept between rebuilds: its key, role, box
// (from the live layer's origin), rank, colour and text; the table holding it (an index into the
// records, -1 for none); a row's parts, once laid out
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
  table: number;
  parts: ColumnParts | undefined;
  foreign: boolean;
  // A group's name's width, as its tab's text is laid out
  nameWidth: number;
}

// A table's or an enum's model: its frame, its header (-1 for none), its rows top to bottom, its
// colour, and the first of its last rows that are timestamps (rows.length for none)
interface Table {
  frame: number;
  header: number;
  rows: number[];
  color: number;
  stamps: number;
}

/**
 * BoardBlocks
 *
 * Usage:  the blocks' layer: `layer` goes in the stage with the bricks, after them; update() each
 *         frame, then hand icons() to the icon layer's update.
 */
export class BoardBlocks {
  readonly layer = new Container();
  private readonly mesh: Mesh<Geometry, Shader>;
  private data = new Float32Array(64 * BLOCK_FLOATS);
  private bytes = new Uint8Array(this.data.buffer);
  private count = 0;
  // The role bricks, kept between rebuilds (their objects reused), and how many are in use
  private readonly bricks: Brick[] = [];
  private used = 0;
  private readonly tables: Table[] = [];
  private tableCount = 0;
  // The icons the blocks draw: name, x, y, side, rank
  private iconNames: string[] = [];
  private iconPlaces = new Float32Array(64 * 4);
  private iconCount = 0;
  // What the model and the instances were built from
  private dataStamp = Number.NaN;
  private drawStamp = Number.NaN;
  private drawHovered: string | undefined;
  private readonly buffers = new WeakMap<ArrayBuffer, number>();
  private nextBuffer = 1;
  private readonly foreign = new Set<string>();
  private foreignHash = Number.NaN;
  // The texts decoded from each chunk, by brick, so a rebuild reads no UTF-8 again
  private readonly decoded = new WeakMap<ArrayBuffer, Map<number, string>>();

  constructor() {
    this.mesh = makeMesh(this.data);
    this.layer.addChild(this.mesh);
  }

  /** The blocks drawn on the last frame. */
  get drawn(): number {
    return this.count;
  }

  /**
   * update
   *
   * Args:
   *   - squares: the chunks drawn this frame as squares
   *   - live:    the live layer (its chunks, its bricks; its origin is the layer's)
   *   - arrows:  the page's arrows, the relations among them making foreign keys
   *   - hovered: the brick hovered, if any
   *   - scale:   the view's, screen pixels a board unit
   *   - measure: the font's widths, once loaded (no row is laid out before)
   *
   * Returns: the draws made: one when some block is drawn, else none
   */
  update(
    squares: readonly { cx: number; cy: number }[],
    live: LiveLayer,
    arrows: ArrowStore,
    hovered: string | undefined,
    scale: number,
    measure: BlockMeasure | undefined,
  ): number {
    const stamp = this.stampOf(squares, live, arrows, measure !== undefined);

    if (stamp === 0 && this.used === 0 && this.dataStamp === 0) {
      return 0;
    }

    if (stamp !== this.dataStamp) {
      this.dataStamp = stamp;
      this.build(squares, live, measure);
      this.drawStamp = Number.NaN;
    }

    // The instances depend on the hovered row, the zoom's band and a group's tab growth
    const band = scale < HEADER_ONLY_BELOW ? 2 : scale < BARS_BELOW ? 1 : 0;
    const growth = Math.round(titleGrowth(GROUP_TITLE_SIZE, scale) * 100);
    const draw = band * 100_000 + growth;

    if (draw !== this.drawStamp || hovered !== this.drawHovered) {
      this.drawStamp = draw;
      this.drawHovered = hovered;
      this.emit(hovered, band, growth / 100);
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
  }

  // A number that changes when what the model is built from does: the drawn chunks holding
  // roles (each buffer by its own number), the live layer's edits and origin, the relations and
  // whether the font is in; 0 when no role brick is drawn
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
      arrows.relationStarts(RELATION_ROLE, this.foreign);
    }

    hash = (Math.imul(hash, 31) + live.edits) | 0;
    hash = (Math.imul(hash, 31) + Math.round(live.origin.x)) | 0;
    hash = (Math.imul(hash, 31) + Math.round(live.origin.y)) | 0;
    hash = (Math.imul(hash, 31) + starts) | 0;

    // Never 0, which says no role is drawn; the font's arrival changes it
    return (Math.imul(hash, 4) + (font ? 2 : 0)) | 1;
  }

  // The model built again: the role bricks read, each row and header given its table, the rows
  // laid out
  private build(
    squares: readonly { cx: number; cy: number }[],
    live: LiveLayer,
    measure: BlockMeasure | undefined,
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
        depthRank(brick.rank, isFrameRole(fields.role)),
        fields.color,
        fields.text,
      );
    }

    this.gather(measure);
  }

  // A chunk's role bricks read, those the live layer hides (their width 0) left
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
        depthRank(chunk.order[i] ?? 0, isFrameRole(role)),
        bytes[at * 4 + COLOR_OFFSET] ?? 0,
        text,
      );
    }
  }

  // A role brick kept, in an object reused from the last build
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
        table: -1,
        parts: undefined,
        foreign: false,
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
      brick.table = -1;
      brick.parts = undefined;
      brick.foreign = false;
      brick.nameWidth = 0;
    }

    this.used += 1;
  }

  // Each header and row given the smallest table holding its centre; the tables' rows sorted top
  // to bottom, laid out, their colour and timestamps found
  private gather(measure: BlockMeasure | undefined): void {
    this.tableCount = 0;
    const bricks = this.bricks;

    for (let t = 0; t < this.used; t += 1) {
      const frame = bricks[t];

      if (frame?.role !== BLOCK_TABLE && frame?.role !== BLOCK_ENUM) {
        continue;
      }

      let table = this.tables[this.tableCount];

      if (!table) {
        table = { frame: t, header: -1, rows: [], color: 2, stamps: 0 };
        this.tables.push(table);
      }

      table.frame = t;
      table.header = -1;
      table.rows.length = 0;
      table.color = 2;
      frame.table = this.tableCount;
      this.tableCount += 1;
    }

    for (let b = 0; b < this.used; b += 1) {
      const brick = bricks[b];

      if (brick?.role === BLOCK_GROUP && measure) {
        brick.nameWidth = measure(brick.text.trim(), 1) * GROUP_FONT;
      }

      if (
        !brick ||
        (brick.role !== BLOCK_TABLE_NAME &&
          brick.role !== BLOCK_COLUMN &&
          brick.role !== BLOCK_ENUM_VALUE)
      ) {
        continue;
      }

      const cx = brick.x + brick.width / 2;
      const cy = brick.y + brick.height / 2;
      let best = -1;
      let bestArea = Infinity;

      for (let t = 0; t < this.tableCount; t += 1) {
        const frame = bricks[this.tables[t]?.frame ?? 0];

        if (
          frame &&
          cx >= frame.x &&
          cx <= frame.x + frame.width &&
          cy >= frame.y &&
          cy <= frame.y + frame.height &&
          frame.width * frame.height < bestArea
        ) {
          best = t;
          bestArea = frame.width * frame.height;
        }
      }

      const table = this.tables[best];

      if (!table) {
        continue;
      }

      brick.table = best;

      if (brick.role === BLOCK_TABLE_NAME) {
        table.header = b;
        table.color = brick.color;
      } else {
        table.rows.push(b);
        brick.foreign = brick.role === BLOCK_COLUMN && this.foreign.has(brick.key);
        brick.parts = measure
          ? columnParts(brick.text, brick.width, measure, brick.role === BLOCK_ENUM_VALUE)
          : undefined;
      }
    }

    for (let t = 0; t < this.tableCount; t += 1) {
      const table = this.tables[t];

      if (!table) {
        continue;
      }

      table.rows.sort((a, b) => (bricks[a]?.y ?? 0) - (bricks[b]?.y ?? 0));
      // The timestamps kept apart: the last rows, when they all are
      let stamps = table.rows.length;

      while (stamps > 0 && bricks[table.rows[stamps - 1] ?? 0]?.parts?.timestamp === true) {
        stamps -= 1;
      }

      table.stamps = stamps;
    }
  }

  // The instances and icons written from the model, for the zoom's band (0 all, 1 bars, 2 the
  // headers alone), the hovered row and a group's tab growth
  private emit(hovered: string | undefined, band: number, growth: number): void {
    this.count = 0;
    this.iconCount = 0;
    const bricks = this.bricks;

    for (let b = 0; b < this.used; b += 1) {
      const group = bricks[b];

      if (group?.role === BLOCK_GROUP) {
        this.group(group, growth);
      }
    }

    for (let t = 0; t < this.tableCount; t += 1) {
      const table = this.tables[t];
      const frame = table ? bricks[table.frame] : undefined;

      if (table && frame) {
        this.table(table, frame, hovered, band);
      }
    }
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
    const name = group.text.trim();

    if (name === '') {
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

  // A table or an enum: its card, its header band and icon, its rows' badges, pills, bars and
  // bands; its header alone far out
  private table(table: Table, frame: Brick, hovered: string | undefined, band: number): void {
    const bricks = this.bricks;
    const header = table.header >= 0 ? bricks[table.header] : undefined;
    const color = BRICK_COLORS[table.color] ?? BRICK_COLORS[2];
    const headerOnly = band === 2;
    // A padded table's band is the frame's top HEADER_BAND, its header brick lying inside it; a
    // table made before has its header brick for its band
    const inset = header ? headerInset(header.height) : 0;
    const bandHeight = header ? (inset > 0 ? HEADER_BAND : header.y + header.height - frame.y) : 0;
    const height = headerOnly && header ? bandHeight : frame.height;
    this.box(
      frame.x,
      frame.y,
      frame.width,
      height,
      CARD_RADIUS,
      CARD_RADIUS,
      CARD_FILL,
      CARD_LINE,
      CARD_BORDER,
      frame.rank,
      true,
    );

    if (header) {
      const last = headerOnly || table.rows.length === 0;
      this.box(
        frame.x + CARD_BORDER,
        frame.y + CARD_BORDER,
        frame.width - 2 * CARD_BORDER,
        bandHeight - CARD_BORDER,
        CARD_RADIUS - CARD_BORDER,
        last ? CARD_RADIUS - CARD_BORDER : 0,
        color,
        0,
        0,
        header.rank,
        false,
      );
      const icon = frame.text.trim();
      this.icon(
        /^[a-z0-9-]{1,64}$/.test(icon) ? icon : frame.role === BLOCK_ENUM ? ENUM_ICON : TABLE_ICON,
        frame.x + HEADER_PADDING,
        frame.y + (bandHeight - HEADER_ICON) / 2,
        HEADER_ICON,
        header.rank,
      );
    }

    if (headerOnly) {
      return;
    }

    // The timestamps' band and the line above it
    const first = bricks[table.rows[table.stamps] ?? -1];

    if (first) {
      const bottom = frame.y + frame.height - CARD_BORDER;
      this.box(
        frame.x + CARD_BORDER,
        first.y - 1,
        frame.width - 2 * CARD_BORDER,
        bottom - first.y + 1,
        0,
        CARD_RADIUS - CARD_BORDER,
        tint(color, STAMP_TINT),
        0,
        0,
        frame.rank,
        false,
      );
      this.box(
        frame.x + CARD_BORDER,
        first.y - 1,
        frame.width - 2 * CARD_BORDER,
        1,
        0,
        0,
        CARD_LINE,
        0,
        0,
        frame.rank,
        false,
      );
    }

    for (const r of table.rows) {
      const row = bricks[r];

      if (row) {
        this.row(row, color, row.key === hovered, band === 1);
      }
    }
  }

  // A row: its hover band, its badge and glyph, its pills, and its texts' bars when zoomed out
  private row(row: Brick, color: number, hovered: boolean, bars: boolean): void {
    // The row drawn in its brick's middle, ROW_DRAWN high (30 for an enum's value; a brick made
    // before may be lower)
    const drawn = Math.min(row.height, row.role === BLOCK_COLUMN ? ROW_DRAWN : ROW_DRAWN - 4);
    const drawnY = row.y + (row.height - drawn) / 2;

    if (hovered) {
      this.box(
        row.x,
        drawnY,
        row.width,
        drawn,
        ROW_RADIUS,
        ROW_RADIUS,
        HOVER_BAND,
        0,
        0,
        row.rank,
        false,
      );
    }

    const parts = row.parts;

    if (!parts) {
      return;
    }

    const middle = row.y + row.height / 2;
    const badge =
      parts.badge === BADGE_KEY
        ? BADGE_KEY
        : parts.badge === BADGE_UNIQUE
          ? BADGE_UNIQUE
          : row.foreign
            ? BADGE_LINK
            : BADGE_NONE;

    if (badge !== BADGE_NONE) {
      const x = row.x + ROW_PADDING;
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
        row.rank,
        false,
      );

      if (badge !== BADGE_UNIQUE) {
        this.icon(
          badge === BADGE_KEY ? KEY_ICON : LINK_ICON,
          x + (BADGE_SIZE - BADGE_ICON) / 2,
          middle - BADGE_ICON / 2,
          BADGE_ICON,
          row.rank,
        );
      }
    }

    for (const pill of parts.pills) {
      this.box(
        row.x + pill.x,
        middle - PILL_HEIGHT / 2,
        pill.width,
        PILL_HEIGHT,
        PILL_RADIUS,
        PILL_RADIUS,
        MUTED,
        0,
        0,
        row.rank,
        false,
      );
    }

    if (bars) {
      const barY = middle - BAR_HEIGHT / 2;
      const radius = BAR_HEIGHT / 2;

      if (parts.nameWidth > 0) {
        this.box(
          row.x + parts.nameX,
          barY,
          parts.nameWidth,
          BAR_HEIGHT,
          radius,
          radius,
          BAR_GREY,
          0,
          0,
          row.rank,
          false,
        );
      }

      if (parts.typeWidth > 0) {
        this.box(
          row.x + parts.typeX,
          barY,
          parts.typeWidth,
          BAR_HEIGHT,
          radius,
          radius,
          parts.enumType ? tint(color, 0.4) : BAR_GREY,
          0,
          0,
          row.rank,
          false,
        );
      }
    }
  }

  // A rounded box written: its corners at the top and at the bottom, its fill and line
  // (0xRRGGBB, opaque; a line of width 0 for none), its rank, whether it casts the card's shadow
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
    writeColor(this.bytes, (at + 6) * 4, fill, 255);
    writeColor(this.bytes, (at + 7) * 4, line, lineWidth > 0 ? 255 : 0);
    data[at + 8] = lineWidth;
    data[at + 9] = rank;
    data[at + 10] = shadow ? 1 : 0;
    data[at + 11] = 0;
    this.count += 1;
  }

  // An icon kept for the icon layer, white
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
    this.iconPlaces[at + 3] = rank;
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
  }
}

// Whether a role's brick is a frame, ranked in the frames' band (depth.ts): a table, an enum, a
// group
function isFrameRole(role: number): boolean {
  return role === BLOCK_TABLE || role === BLOCK_ENUM || role === BLOCK_GROUP;
}

// A colour written as four bytes, red first
function writeColor(bytes: Uint8Array, at: number, color: number, alpha: number): void {
  bytes[at] = (color >>> 16) & 0xff;
  bytes[at + 1] = (color >>> 8) & 0xff;
  bytes[at + 2] = color & 0xff;
  bytes[at + 3] = alpha;
}

// The blocks' mesh: one quad instanced a block, tested and written in the depth buffer as a brick
function makeMesh(data: Float32Array): Mesh<Geometry, Shader> {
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
  state.depthMask = true;
  const mesh = new Mesh({ geometry, shader, state });
  mesh.renderable = false;

  return mesh;
}
