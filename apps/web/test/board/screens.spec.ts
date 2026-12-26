// The bars above the drawn screens (docs/specs/one-simple-app.md, items 14 and 18), away from the DOM:
// which frames are screens, where a bar stands and what it has room for, the thirty shown, the one under
// the pointer, and the names of the files.
import type { PlayLink } from '../../src/board/play.js';
import {
  BAR_GAP,
  BAR_HEIGHT,
  barPlace,
  barred,
  clearOfBars,
  fileName,
  isDeviceSize,
  leadsOn,
  MOST_BARS,
  nearest,
  screenUnder,
} from '../../src/board/screens.js';

const VIEWPORT = { width: 1_000, height: 800 };
const phone = { minX: 0, minY: 0, maxX: 390, maxY: 844 };

describe('which frames are screens', () => {
  it('takes the sizes of devices, upright or turned, and no other', () => {
    expect(isDeviceSize(390, 844)).toBe(true);
    expect(isDeviceSize(844, 390)).toBe(true);
    expect(isDeviceSize(1440, 900)).toBe(true);
    expect(isDeviceSize(800, 600)).toBe(false);
    expect(isDeviceSize(794, 1123)).toBe(false);
  });

  it('takes a frame that leads to another, not one that only changes itself', () => {
    const link = (action: PlayLink['action'], more = {}): PlayLink => ({
      brick: 1,
      event: 'press',
      action,
      ...more,
    });
    expect(leadsOn(link('screen'))).toBe(true);
    expect(leadsOn(link('overlay'))).toBe(true);
    expect(leadsOn(link('screen', { broken: true }))).toBe(false);
    expect(leadsOn(link('variant'))).toBe(false);
    expect(leadsOn(link('page'))).toBe(false);
    expect(leadsOn(undefined)).toBe(false);
  });
});

describe('barPlace', () => {
  it('stands just above its frame, as wide, at any zoom', () => {
    for (const scale of [0.5, 1, 3]) {
      const place = barPlace(phone, { centerX: 195, centerY: 0, scale }, VIEWPORT);
      expect(place?.top).toBe(400 - BAR_GAP - BAR_HEIGHT);
      expect(place?.width).toBe(390 * scale);
      expect(place?.left).toBe(500 - 195 * scale);
    }
  });

  it('has room for all, for Play, then for the name alone', () => {
    const room = (width: number): string | undefined =>
      barPlace(phone, { centerX: 0, centerY: 0, scale: width / 390 }, VIEWPORT)?.room;
    expect(room(190)).toBe('all');
    expect(room(189)).toBe('play');
    expect(room(90)).toBe('play');
    expect(room(89)).toBe('name');
    expect(room(20)).toBeUndefined();
  });

  it('is not shown out of sight', () => {
    expect(barPlace(phone, { centerX: 2_000, centerY: 0, scale: 1 }, VIEWPORT)).toBeUndefined();
    expect(barPlace(phone, { centerX: 0, centerY: -500, scale: 1 }, VIEWPORT)).toBeUndefined();
  });
});

describe('clearOfBars', () => {
  const view = { centerX: 195, centerY: 300, scale: 1 };
  // The bar is from 64 to 96, its frame's top at 100
  const label = (x: number, y: number) => ({ x, y, width: 80, height: 20 });

  afterEach(() => {
    barred.frames = [];
  });

  it('puts a label over the bar it would cover, and leaves any other', () => {
    barred.frames = [phone];
    expect(clearOfBars(label(400, 74), view, VIEWPORT)).toBe(64 - BAR_GAP - 20);
    expect(clearOfBars(label(400, 200), view, VIEWPORT)).toBe(200);
    expect(clearOfBars(label(900, 74), view, VIEWPORT)).toBe(74);
  });

  it('puts it under the bar at the top of the board', () => {
    barred.frames = [phone];
    const low = { ...view, centerY: 360 };
    expect(clearOfBars(label(400, 14), low, VIEWPORT)).toBe(4 + BAR_HEIGHT + 2 * BAR_GAP);
  });
});

describe('the bars shown', () => {
  it('are the nearest to the middle, thirty at most, in their order', () => {
    const screens = Array.from({ length: 100 }, (_, i) => ({
      id: i,
      box: { minX: i * 500, minY: 0, maxX: i * 500 + 390, maxY: 844 },
    }));
    const kept = nearest(screens, { centerX: 25_195, centerY: 422, scale: 0.02 });
    expect(kept).toHaveLength(MOST_BARS);
    expect(kept.map(({ id }) => id)).toEqual(kept.map(({ id }) => id).toSorted((a, b) => a - b));
    expect(kept.some(({ id }) => id === 50)).toBe(true);
    expect(kept.some(({ id }) => id === 0)).toBe(false);
  });

  it('has the pointer over the frame, its bar and the gap between', () => {
    const one = { place: { left: 100, top: 50, width: 200, room: 'all' as const }, height: 300 };
    expect(screenUnder([one], 150, 60)).toBe(one);
    expect(screenUnder([one], 150, 50 + BAR_HEIGHT + 1)).toBe(one);
    expect(screenUnder([one], 150, 380)).toBe(one);
    expect(screenUnder([one], 150, 400)).toBeUndefined();
    expect(screenUnder([one], 99, 60)).toBeUndefined();
  });
});

describe('fileName', () => {
  it('keeps the words, and gives each its own', () => {
    const taken = new Set<string>();
    expect(fileName('In flight', taken)).toBe('in-flight');
    expect(fileName('In  flight!', taken)).toBe('in-flight-2');
    expect(fileName('Écran: 1/2')).toBe('écran-1-2');
    expect(fileName('../..')).toBe('screen');
  });
});
