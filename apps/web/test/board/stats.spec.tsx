// @vitest-environment jsdom
// The stats overlay (docs/specs/inspector.md, criteria 11 and 12): the frames' figures read from
// a ring of intervals; the six sections and every `data-stat` of before; a section closed kept
// closed at the next visit, its figures still in the page; a stored value it cannot read
// ignored; "Copy" giving one line a figure.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { RenderStats } from '../../src/board/board-renderer.js';
import {
  frameFigures,
  OPEN_KEY,
  readOpen,
  RING_SIZE,
  statSections,
  statsText,
  TimedRing,
  type StatsInput,
} from '../../src/board/stats-figures.js';
import { StatsPanel } from '../../src/board/stats-sections.js';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const STATS: RenderStats = {
  mode: 'squares',
  drawnSquares: 1200,
  totalSquares: 1_000_000,
  drawnTexts: 40,
  textsMode: 'html',
  htmlTexts: 312,
  loadedChunks: 3,
  totalChunks: 10,
  loadedObjects: 0,
  drawnTiles: 0,
  drawCalls: 5,
  gpuBytes: 4 * 1024 * 1024,
  imageBytes: 0,
  imagesTextured: 0,
  iconsDrawn: 0,
  iconCells: 0,
  liveBricks: 2,
  pendingChanges: 1,
  tileBytes: 1024 * 1024,
  waitingChunks: 7,
  gridAlpha: 0.5,
  drawMs: 1.25,
  drawAt: 900,
  previewAt: 240,
  squaresAt: undefined,
  frames: 0,
  asleep: false,
};

const INPUT: StatsInput = {
  now: 10_000,
  frames: frameFigures(new TimedRing(), new TimedRing(), 10_000),
  stats: STATS,
  view: { centerX: 10, centerY: -20, scale: 0.5 },
  viewport: { width: 1280, height: 800 },
  zoom: 50,
  pointer: undefined,
  heapBytes: undefined,
  save: 'saving',
  sending: 1,
  retry: { attempt: 1, of: 3, at: 11_500 },
  lastSyncAt: 8_800,
  pollFailing: false,
  history: { undo: 3, redo: 1 },
  board: { version: 3, seq: 40, baked: 38 },
  tool: 'select',
  selected: 2,
  hovered: '#4',
  editing: undefined,
};

// Every figure the tests and the bench read before B2
const BEFORE = [
  'fps',
  'interval',
  'mode',
  'drawn',
  'texts',
  'total',
  'chunks',
  'live',
  'pending',
  'draw-calls',
  'gpu',
  'center',
  'scale',
];

describe('frameFigures', () => {
  it('reads the mean, p95 and worst of the last 2 s, the drops of the last 10 s', () => {
    const intervals = new TimedRing();
    const draws = new TimedRing();
    let at = 0;

    // 8 s ago, a frame of 50 ms; then 16 ms frames, one of 40 ms within the last 2 s
    for (const interval of [50, ...Array<number>(400).fill(16), 40, 16, 16]) {
      at += interval;
      intervals.push(at, interval);
      draws.push(at, 2);
    }

    const figures = frameFigures(intervals, draws, at);
    const recent = intervals.since(at - 2_000);

    expect(recent.length).toBeGreaterThan(120);
    expect(recent.length).toBeLessThan(130);
    expect(figures.worst).toBe(40);
    expect(figures.p95).toBe(16);
    expect(figures.mean).toBeCloseTo(recent.reduce((a, b) => a + b, 0) / recent.length);
    expect(figures.fps).toBeCloseTo(1000 / figures.mean);
    expect(figures.dropped).toBe(2);
    expect(figures.drawMean).toBe(2);
  });

  it('keeps the last RING_SIZE samples, and nothing gives zeros', () => {
    const ring = new TimedRing();

    for (let i = 1; i <= RING_SIZE + 10; i += 1) {
      ring.push(i, i);
    }

    expect(ring.since(0)).toHaveLength(RING_SIZE);
    expect(ring.since(0)[0]).toBe(11);
    expect(frameFigures(new TimedRing(), new TimedRing(), 0)).toEqual({
      fps: 0,
      mean: 0,
      p95: 0,
      worst: 0,
      dropped: 0,
      drawMean: 0,
    });
  });
});

describe('statSections', () => {
  it('has the six sections, every figure of before among them', () => {
    const sections = statSections(INPUT);
    const stats = sections.flatMap((section) => section.rows.map((row) => row.stat));

    expect(sections.map((section) => section.title)).toEqual([
      'Frames',
      'Rendering',
      'Loading',
      'Editing and network',
      'View',
      'Selection',
    ]);
    expect(stats).toEqual(expect.arrayContaining(BEFORE));
    expect(new Set(stats).size).toBe(stats.length);
  });

  it('writes the retry, the poll, the version and the GPU', () => {
    const text = statsText(statSections(INPUT));

    expect(text).toContain('Editing and network: Retry 1 / 3 in 1.5 s');
    expect(text).toContain('Editing and network: Last description 1.2 s ago');
    expect(text).toContain('Editing and network: Version / seq / baked 3 / 40 / 38');
    expect(text).toContain('Loading: GPU memory 4.0 MB (bricks 3.0 MB)');
    expect(text).toContain('View: Visible extent 2560 × 1600 units');
    expect(text).toContain('Selection: Hovered #4');
    expect(text).toContain('Editing and network: History (undo / redo) 3 / 1');
  });
});

describe('readOpen', () => {
  it('opens Images and Rendu at first, and for a value it cannot read', () => {
    expect(readOpen(null)).toEqual(['images', 'rendu']);
    expect(readOpen('{')).toEqual(['images', 'rendu']);
    expect(readOpen('["images","nope"]')).toEqual(['images', 'rendu']);
    expect(readOpen('["vue"]')).toEqual(['vue']);
  });
});

describe('StatsPanel', () => {
  it('keeps a section closed at the next visit, its figures in the page, and copies them', async () => {
    const sections = statSections(INPUT);
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });

    const first = render(<StatsPanel sections={sections} />);
    const images = screen.getByRole('button', { name: 'Frames' });

    expect(images.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('button', { name: 'View' }).getAttribute('aria-expanded')).toBe(
      'false',
    );
    fireEvent.click(images);
    expect(JSON.parse(localStorage.getItem(OPEN_KEY) ?? '')).toEqual(['rendu']);
    first.unmount();

    const { container } = render(<StatsPanel sections={sections} />);

    expect(screen.getByRole('button', { name: 'Frames' }).getAttribute('aria-expanded')).toBe(
      'false',
    );

    for (const stat of BEFORE) {
      expect(container.querySelector(`[data-stat="${stat}"]`)).not.toBeNull();
    }

    const fps = container.querySelector('[data-stat="fps"]');
    expect(fps?.closest('dl')?.hidden).toBe(true);
    expect(container.querySelector('[data-stat="chunks"]')?.getAttribute('data-total')).toBe('10');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      await Promise.resolve();
    });

    const copied = (writeText.mock.calls[0] as unknown as [string])[0];
    expect(copied.split('\n')).toHaveLength(
      sections.reduce((sum, section) => sum + section.rows.length, 0),
    );
    expect(copied.split('\n')[0]).toMatch(/^Frames: Frames\/s /);
    expect(screen.getByRole('button', { name: 'Copied' })).toBeDefined();
  });

  it('folds to its head', () => {
    const { container } = render(<StatsPanel sections={statSections(INPUT)} />);

    fireEvent.click(screen.getByRole('button', { name: 'Fold stats' }));

    expect(container.querySelector<HTMLElement>('.stats-body')?.hidden).toBe(true);
    expect(screen.getByRole('button', { name: 'Unfold stats' })).toBeDefined();
  });
});
