// The stats overlay's figures (docs/specs/inspector.md, Key functionality 11): a ring of timed
// samples (the frame intervals, the draw times), the frames' figures read from it, and the six
// sections of figures, each with its `data-stat`, from what the engine shows now. Pure: the
// overlay renders them and copies them as text.
import type { View } from './camera.js';
import type { RenderStats } from './board-renderer.js';
import type { Tool, SaveState } from './shell-store.js';
import { SAVE_WORDS as SAVE_LABELS } from '../ui/shell/page-tree.js';

/** How many samples a ring keeps: 10 s at 60 images per second. */
export const RING_SIZE = 600;

/** The window of the mean, the p95 and the worst, in ms. */
const RECENT_MS = 2_000;

/** The window of the frames dropped, in ms. */
const DROPPED_WINDOW_MS = 10_000;

/** A frame dropped: an interval longer than two at 60 images per second, in ms. */
const DROPPED_MS = 33;

const MS_PER_SECOND = 1000;
const BYTES_PER_MB = 1024 * 1024;

/**
 * TimedRing
 *
 * Usage:  `push(at, value)` for each sample, `since(from)` for those after a time; it keeps the
 *         last RING_SIZE.
 */
export class TimedRing {
  private readonly at: Float64Array;
  private readonly values: Float64Array;
  private next = 0;
  private count = 0;

  constructor(private readonly size = RING_SIZE) {
    this.at = new Float64Array(size);
    this.values = new Float64Array(size);
  }

  push(at: number, value: number): void {
    this.at[this.next] = at;
    this.values[this.next] = value;
    this.next = (this.next + 1) % this.size;
    this.count = Math.min(this.count + 1, this.size);
  }

  /** The values of the samples taken after `from`, oldest first. */
  since(from: number): number[] {
    const values: number[] = [];

    for (let i = this.count; i > 0; i -= 1) {
      const index = (this.next - i + this.size) % this.size;

      if ((this.at[index] ?? 0) > from) {
        values.push(this.values[index] ?? 0);
      }
    }

    return values;
  }
}

/**
 * FrameFigures
 *
 * Fields:
 *   - fps:           images per second, from the mean
 *   - mean, p95, worst: the frame intervals of the last RECENT_MS, in ms
 *   - dropped:       the intervals over DROPPED_MS in the last DROPPED_WINDOW_MS
 *   - drawMean:      the mean time of draw() over RECENT_MS, in ms
 */
export interface FrameFigures {
  fps: number;
  mean: number;
  p95: number;
  worst: number;
  dropped: number;
  drawMean: number;
}

const meanOf = (values: readonly number[]): number =>
  values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;

/**
 * frameFigures
 *
 * Args:    intervals: the frame intervals' ring; draws: the draw times' ring; now: the time
 * Returns: the figures of the frames
 */
export function frameFigures(intervals: TimedRing, draws: TimedRing, now: number): FrameFigures {
  const recent = intervals.since(now - RECENT_MS);
  const sorted = [...recent].sort((a, b) => a - b);
  const mean = meanOf(recent);

  return {
    fps: mean > 0 ? MS_PER_SECOND / mean : 0,
    mean,
    p95: sorted[Math.max(0, Math.ceil(sorted.length * 0.95) - 1)] ?? 0,
    worst: sorted[sorted.length - 1] ?? 0,
    dropped: intervals.since(now - DROPPED_WINDOW_MS).filter((value) => value > DROPPED_MS).length,
    drawMean: meanOf(draws.since(now - RECENT_MS)),
  };
}

/**
 * StatsInput
 *
 * Usage:  what the sections show, read from the engine at a refresh.
 */
export interface StatsInput {
  now: number;
  frames: FrameFigures;
  stats: RenderStats;
  view: View;
  viewport: { width: number; height: number };
  zoom: number;
  pointer: { x: number; y: number } | undefined;
  heapBytes: number | undefined;
  save: SaveState;
  sending: number;
  retry: { attempt: number; of: number; at: number } | undefined;
  lastSyncAt: number | undefined;
  pollFailing: boolean;
  history: { undo: number; redo: number };
  board: { version: number | undefined; seq: number; baked: number };
  tool: Tool;
  selected: number;
  hovered: string | undefined;
  editing: string | undefined;
}

/** A figure: its name, its text, its `data-stat` and data attributes. */
export interface StatRow {
  name: string;
  text: string;
  stat: string;
  data?: Record<string, string | number>;
}

/** A section of the overlay. */
export interface StatSection {
  id: SectionId;
  title: string;
  rows: StatRow[];
}

/** The sections, in the overlay's order. */
const SECTION_IDS = ['images', 'rendu', 'chargement', 'edition', 'vue', 'selection'] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** The sections open at the first visit. */
const OPEN_FIRST: readonly SectionId[] = ['images', 'rendu'];

const NONE = '—';
const TOOLS: Record<Tool, string> = {
  select: 'Select',
  hand: 'Hand',
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  diamond: 'Diamond',
  note: 'Note',
  text: 'Text',
  frame: 'Frame',
  arrow: 'Elbow arrow',
  line: 'Line',
  pencil: 'Pencil',
  remark: 'Remark',
  eraser: 'Eraser',
  table: 'Table',
  relation: 'Relation',
  enum: 'Enum',
  type: 'Named type',
  group: 'Group',
};
const MODES = { tiles: 'preview', squares: 'bricks' } as const;

// One formatter for every count: `toLocaleString` builds one a call
const COUNT_FORMAT = new Intl.NumberFormat('en-US');
const count = (value: number): string => COUNT_FORMAT.format(value);
const ms = (value: number): string => `${value.toFixed(1)} ms`;
const mb = (bytes: number): string => `${(bytes / BYTES_PER_MB).toFixed(1)} MB`;
const seconds = (value: number): string => `${(value / MS_PER_SECOND).toFixed(1)} s`;

/**
 * statSections
 *
 * Args:    input: what the engine shows now
 * Returns: the six sections and their figures
 */
export function statSections(input: StatsInput): StatSection[] {
  const { frames, stats, view } = input;

  return [
    {
      id: 'images',
      title: 'Frames',
      rows: [
        { name: 'Frames/s', text: frames.fps.toFixed(0), stat: 'fps' },
        { name: 'Mean interval', text: ms(frames.mean), stat: 'interval' },
        { name: 'p95', text: ms(frames.p95), stat: 'interval-p95' },
        { name: 'Worst', text: ms(frames.worst), stat: 'interval-worst' },
        {
          name: 'Dropped (> 33 ms, 10 s)',
          text: count(frames.dropped),
          stat: 'dropped',
          data: { value: frames.dropped },
        },
        {
          name: 'Draw',
          text: `${ms(stats.drawMs)} · mean ${ms(frames.drawMean)}`,
          stat: 'draw-ms',
          data: { value: stats.drawMs, mean: frames.drawMean },
        },
        // The board's frames drawn, none while it sleeps under a variables page
        // (docs/specs/variables-pages.md)
        {
          name: 'Board frames',
          text: stats.asleep ? `${count(stats.frames)} · asleep` : count(stats.frames),
          stat: 'board-frames',
          data: { value: stats.frames, asleep: stats.asleep ? 1 : 0 },
        },
      ],
    },
    {
      id: 'rendu',
      title: 'Rendering',
      rows: [
        { name: 'Mode', text: MODES[stats.mode], stat: 'mode', data: { value: stats.mode } },
        {
          name: 'Bricks drawn',
          text: count(stats.drawnSquares),
          stat: 'drawn',
          data: { value: stats.drawnSquares },
        },
        {
          name: 'Bricks on the board',
          text: count(stats.totalSquares),
          stat: 'total',
          data: { value: stats.totalSquares },
        },
        {
          name: 'Texts (browser)',
          text: stats.textsMode === 'html' ? count(stats.htmlTexts) : 'GPU',
          stat: 'htmlTexts',
          data: { mode: stats.textsMode, value: stats.htmlTexts },
        },
        {
          name: 'Texts drawn',
          text: count(stats.drawnTexts),
          stat: 'texts',
          data: { value: stats.drawnTexts },
        },
        {
          name: 'Tiles drawn',
          text: count(stats.drawnTiles),
          stat: 'tiles',
          data: { value: stats.drawnTiles },
        },
        {
          name: 'Draw calls',
          text: String(stats.drawCalls),
          stat: 'draw-calls',
          data: { value: stats.drawCalls },
        },
        {
          name: 'Dots',
          text: stats.gridAlpha > 0 ? `opacity ${stats.gridAlpha.toFixed(2)}` : 'hidden',
          stat: 'grid',
          data: { value: stats.gridAlpha },
        },
      ],
    },
    {
      id: 'chargement',
      title: 'Loading',
      rows: [
        {
          name: 'Chunks loaded',
          text: `${String(stats.loadedChunks)} / ${String(stats.totalChunks)}`,
          stat: 'chunks',
          data: { value: stats.loadedChunks, total: stats.totalChunks },
        },
        {
          name: 'Chunks waiting',
          text: count(stats.waitingChunks),
          stat: 'chunks-waiting',
          data: { value: stats.waitingChunks },
        },
        {
          name: 'GPU memory',
          text: `${mb(stats.gpuBytes)} (bricks ${mb(stats.gpuBytes - stats.tileBytes)})`,
          stat: 'gpu',
          data: { value: stats.gpuBytes },
        },
        {
          name: 'Pictures',
          text: `${mb(stats.imageBytes)} of textures, ${String(stats.imagesTextured)} drawn with theirs`,
          stat: 'images',
          data: { value: stats.imageBytes, textured: stats.imagesTextured },
        },
        {
          name: 'Icons',
          text: `${count(stats.iconsDrawn)} drawn, ${String(stats.iconCells)} atlas cells`,
          stat: 'icons',
          data: { value: stats.iconsDrawn, cells: stats.iconCells },
        },
        {
          name: 'JavaScript heap',
          text: input.heapBytes === undefined ? NONE : mb(input.heapBytes),
          stat: 'heap',
        },
        {
          name: 'Full preview',
          text: stats.previewAt === undefined ? NONE : `${stats.previewAt.toFixed(0)} ms`,
          stat: 'mark-preview',
        },
        {
          name: 'Every brick',
          text: stats.squaresAt === undefined ? NONE : `${stats.squaresAt.toFixed(0)} ms`,
          stat: 'mark-squares',
        },
      ],
    },
    {
      id: 'edition',
      title: 'Editing and network',
      rows: [
        { name: 'Saving', text: SAVE_LABELS[input.save], stat: 'save' },
        {
          name: 'Live bricks',
          text: count(stats.liveBricks),
          stat: 'live',
          data: { value: stats.liveBricks },
        },
        {
          name: 'Changes waiting',
          text: count(stats.pendingChanges),
          stat: 'pending',
          data: { value: stats.pendingChanges },
        },
        {
          name: 'Sending',
          text: count(input.sending),
          stat: 'sending',
          data: { value: input.sending },
        },
        {
          name: 'Retry',
          text: input.retry
            ? `${String(input.retry.attempt)} / ${String(input.retry.of)} in ${seconds(
                Math.max(0, input.retry.at - input.now),
              )}`
            : NONE,
          stat: 'retry',
        },
        {
          name: 'Last description',
          text:
            (input.lastSyncAt === undefined
              ? NONE
              : `${seconds(input.now - input.lastSyncAt)} ago`) +
            (input.pollFailing ? ' · failing' : ''),
          stat: 'poll',
        },
        {
          name: 'History (undo / redo)',
          text: `${String(input.history.undo)} / ${String(input.history.redo)}`,
          stat: 'history',
          data: { undo: input.history.undo, redo: input.history.redo },
        },
        {
          name: 'Version / seq / baked',
          text: `${input.board.version === undefined ? NONE : String(input.board.version)} / ${String(
            input.board.seq,
          )} / ${String(input.board.baked)}`,
          stat: 'version',
        },
      ],
    },
    {
      id: 'vue',
      title: 'View',
      rows: [
        {
          name: 'Center',
          text: `${view.centerX.toFixed(0)}, ${view.centerY.toFixed(0)}`,
          stat: 'center',
          data: { x: view.centerX, y: view.centerY },
        },
        {
          name: 'Zoom',
          text: `${view.scale.toPrecision(3)} px/unit · ${String(input.zoom)}%`,
          stat: 'scale',
          data: { scale: view.scale },
        },
        {
          name: 'Visible extent',
          text: `${(input.viewport.width / view.scale).toFixed(0)} × ${(
            input.viewport.height / view.scale
          ).toFixed(0)} units`,
          stat: 'extent',
        },
        {
          name: 'Pointer',
          text: input.pointer
            ? `${input.pointer.x.toFixed(0)}, ${input.pointer.y.toFixed(0)}`
            : NONE,
          stat: 'pointer',
        },
      ],
    },
    {
      id: 'selection',
      title: 'Selection',
      rows: [
        { name: 'Tool', text: TOOLS[input.tool], stat: 'tool' },
        {
          name: 'Selected',
          text: count(input.selected),
          stat: 'selected',
          data: { value: input.selected },
        },
        { name: 'Hovered', text: input.hovered ?? NONE, stat: 'hovered' },
        { name: 'Text open', text: input.editing ?? NONE, stat: 'editing' },
      ],
    },
  ];
}

/**
 * statsText
 *
 * Args:    sections: the overlay's sections
 * Returns: every figure, one `section: name value` line each, for a bug report
 */
export function statsText(sections: readonly StatSection[]): string {
  return sections
    .flatMap((section) => section.rows.map((row) => `${section.title}: ${row.name} ${row.text}`))
    .join('\n');
}

/** Where the open sections are kept. */
export const OPEN_KEY = 'applied.stats.open';

/**
 * readOpen
 *
 * Args:    stored: the value kept, null for none
 * Returns: the sections open, OPEN_FIRST for none or a value it cannot read
 */
export function readOpen(stored: string | null): SectionId[] {
  if (stored === null) {
    return [...OPEN_FIRST];
  }

  try {
    const value: unknown = JSON.parse(stored);

    if (Array.isArray(value) && value.every((id) => SECTION_IDS.includes(id as SectionId))) {
      return value as SectionId[];
    }
  } catch {
    // Not JSON: as none
  }

  return [...OPEN_FIRST];
}
