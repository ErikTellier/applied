// The stats overlay's figures (docs/specs/inspector.md, Key functionality 11): a ring of timed
// samples (the frame intervals, the draw times), the frames' figures read from it, and the six
// sections of figures, each with its `data-stat`, from what the engine shows now. Pure: the
// overlay renders them and copies them as text.
import type { View } from './camera.js';
import type { RenderStats } from './board-renderer.js';
import type { Tool, SaveState } from './shell-store.js';
import { SAVE_LABELS } from '../ui/title-card.js';

/** How many samples a ring keeps: 10 s at 60 images per second. */
export const RING_SIZE = 600;

/** The window of the mean, the p95 and the worst, in ms. */
export const RECENT_MS = 2_000;

/** The window of the frames dropped, in ms. */
export const DROPPED_WINDOW_MS = 10_000;

/** A frame dropped: an interval longer than two at 60 images per second, in ms. */
export const DROPPED_MS = 33;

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
export const SECTION_IDS = [
  'images',
  'rendu',
  'chargement',
  'edition',
  'vue',
  'selection',
] as const;
export type SectionId = (typeof SECTION_IDS)[number];

/** The sections open at the first visit. */
export const OPEN_FIRST: readonly SectionId[] = ['images', 'rendu'];

const NONE = '—';
const TOOLS: Record<Tool, string> = {
  select: 'Sélection',
  hand: 'Main',
  rectangle: 'Rectangle',
  arrow: 'Flèche coudée',
  line: 'Ligne',
};
const MODES = { tiles: 'aperçu', squares: 'briques' } as const;

// One formatter for every count: `toLocaleString` builds one a call
const COUNT_FORMAT = new Intl.NumberFormat('fr-FR');
const count = (value: number): string => COUNT_FORMAT.format(value);
const ms = (value: number): string => `${value.toFixed(1)} ms`;
const mb = (bytes: number): string => `${(bytes / BYTES_PER_MB).toFixed(1)} Mo`;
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
      title: 'Images',
      rows: [
        { name: 'Images/s', text: frames.fps.toFixed(0), stat: 'fps' },
        { name: 'Intervalle moyen', text: ms(frames.mean), stat: 'interval' },
        { name: 'p95', text: ms(frames.p95), stat: 'interval-p95' },
        { name: 'Pire', text: ms(frames.worst), stat: 'interval-worst' },
        {
          name: 'Perdues (> 33 ms, 10 s)',
          text: count(frames.dropped),
          stat: 'dropped',
          data: { value: frames.dropped },
        },
        {
          name: 'Dessin',
          text: `${ms(stats.drawMs)} · moy. ${ms(frames.drawMean)}`,
          stat: 'draw-ms',
          data: { value: stats.drawMs, mean: frames.drawMean },
        },
      ],
    },
    {
      id: 'rendu',
      title: 'Rendu',
      rows: [
        { name: 'Mode', text: MODES[stats.mode], stat: 'mode', data: { value: stats.mode } },
        {
          name: 'Briques dessinées',
          text: count(stats.drawnSquares),
          stat: 'drawn',
          data: { value: stats.drawnSquares },
        },
        {
          name: 'Briques du tableau',
          text: count(stats.totalSquares),
          stat: 'total',
          data: { value: stats.totalSquares },
        },
        {
          name: 'Textes (navigateur)',
          text: stats.textsMode === 'html' ? count(stats.htmlTexts) : 'GPU',
          stat: 'htmlTexts',
          data: { mode: stats.textsMode, value: stats.htmlTexts },
        },
        {
          name: 'Textes dessinés',
          text: count(stats.drawnTexts),
          stat: 'texts',
          data: { value: stats.drawnTexts },
        },
        {
          name: 'Tuiles dessinées',
          text: count(stats.drawnTiles),
          stat: 'tiles',
          data: { value: stats.drawnTiles },
        },
        {
          name: 'Appels de dessin',
          text: String(stats.drawCalls),
          stat: 'draw-calls',
          data: { value: stats.drawCalls },
        },
        {
          name: 'Points',
          text: stats.gridAlpha > 0 ? `opacité ${stats.gridAlpha.toFixed(2)}` : 'masqués',
          stat: 'grid',
          data: { value: stats.gridAlpha },
        },
      ],
    },
    {
      id: 'chargement',
      title: 'Chargement',
      rows: [
        {
          name: 'Blocs chargés',
          text: `${String(stats.loadedChunks)} / ${String(stats.totalChunks)}`,
          stat: 'chunks',
          data: { value: stats.loadedChunks, total: stats.totalChunks },
        },
        {
          name: 'Blocs en attente',
          text: count(stats.waitingChunks),
          stat: 'chunks-waiting',
          data: { value: stats.waitingChunks },
        },
        {
          name: 'Mémoire GPU',
          text: `${mb(stats.gpuBytes)} (briques ${mb(stats.gpuBytes - stats.tileBytes)})`,
          stat: 'gpu',
          data: { value: stats.gpuBytes },
        },
        {
          name: 'Tas JavaScript',
          text: input.heapBytes === undefined ? NONE : mb(input.heapBytes),
          stat: 'heap',
        },
        {
          name: 'Aperçu complet',
          text: stats.previewAt === undefined ? NONE : `${stats.previewAt.toFixed(0)} ms`,
          stat: 'mark-preview',
        },
        {
          name: 'Toutes les briques',
          text: stats.squaresAt === undefined ? NONE : `${stats.squaresAt.toFixed(0)} ms`,
          stat: 'mark-squares',
        },
      ],
    },
    {
      id: 'edition',
      title: 'Édition et réseau',
      rows: [
        { name: 'Enregistrement', text: SAVE_LABELS[input.save], stat: 'save' },
        {
          name: 'Briques vivantes',
          text: count(stats.liveBricks),
          stat: 'live',
          data: { value: stats.liveBricks },
        },
        {
          name: 'Modifications en attente',
          text: count(stats.pendingChanges),
          stat: 'pending',
          data: { value: stats.pendingChanges },
        },
        {
          name: 'En cours d’envoi',
          text: count(input.sending),
          stat: 'sending',
          data: { value: input.sending },
        },
        {
          name: 'Nouvel essai',
          text: input.retry
            ? `${String(input.retry.attempt)} / ${String(input.retry.of)} dans ${seconds(
                Math.max(0, input.retry.at - input.now),
              )}`
            : NONE,
          stat: 'retry',
        },
        {
          name: 'Dernière description',
          text:
            (input.lastSyncAt === undefined
              ? NONE
              : `il y a ${seconds(input.now - input.lastSyncAt)}`) +
            (input.pollFailing ? ' · en échec' : ''),
          stat: 'poll',
        },
        {
          name: 'Historique (annuler / rétablir)',
          text: `${String(input.history.undo)} / ${String(input.history.redo)}`,
          stat: 'history',
          data: { undo: input.history.undo, redo: input.history.redo },
        },
        {
          name: 'Version / seq / cuit',
          text: `${input.board.version === undefined ? NONE : String(input.board.version)} / ${String(
            input.board.seq,
          )} / ${String(input.board.baked)}`,
          stat: 'version',
        },
      ],
    },
    {
      id: 'vue',
      title: 'Vue',
      rows: [
        {
          name: 'Centre',
          text: `${view.centerX.toFixed(0)}, ${view.centerY.toFixed(0)}`,
          stat: 'center',
          data: { x: view.centerX, y: view.centerY },
        },
        {
          name: 'Zoom',
          text: `${view.scale.toPrecision(3)} px/unité · ${String(input.zoom)} %`,
          stat: 'scale',
          data: { scale: view.scale },
        },
        {
          name: 'Étendue visible',
          text: `${(input.viewport.width / view.scale).toFixed(0)} × ${(
            input.viewport.height / view.scale
          ).toFixed(0)} unités`,
          stat: 'extent',
        },
        {
          name: 'Pointeur',
          text: input.pointer
            ? `${input.pointer.x.toFixed(0)}, ${input.pointer.y.toFixed(0)}`
            : NONE,
          stat: 'pointer',
        },
      ],
    },
    {
      id: 'selection',
      title: 'Sélection',
      rows: [
        { name: 'Outil', text: TOOLS[input.tool], stat: 'tool' },
        {
          name: 'Sélectionnées',
          text: count(input.selected),
          stat: 'selected',
          data: { value: input.selected },
        },
        { name: 'Survolée', text: input.hovered ?? NONE, stat: 'hovered' },
        { name: 'Texte ouvert', text: input.editing ?? NONE, stat: 'editing' },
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
