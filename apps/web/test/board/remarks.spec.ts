// The remarks of a page (docs/specs/one-simple-app.md, items 27 to 29), without a GPU nor a server: where a pin stands,
// which are in sight, what follows an object, what a deletion, a Play and a settling hide, a new one pinned on an object
// not saved yet, and what the search lists.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Remark, RemarkList } from '../../src/api/remarks.js';
import type { BoardPlay } from '../../src/board/board-play.js';
import { remarkAsks } from '../../src/board/remark-asks.js';
import {
  clearOfBar,
  pinCorner,
  RemarkPins,
  type RemarksHost,
} from '../../src/board/remark-pins.js';
import { asksRemarks, remarkRows } from '../../src/ui/remarks/remark-rows.js';

const remark = (id: number, more: Partial<Remark> = {}): Remark => ({
  id,
  page: 1,
  title: 'The plan',
  x: 0,
  y: 0,
  settled: false,
  texts: [{ id, author: '', text: `Remark ${String(id)}`, at: '2026-12-25T10:00:00.000Z' }],
  ...more,
});

// A board of 800 by 600 pixels at 100 %, its middle at 0, 0, with one object, and what it was asked
function board() {
  const box = { x: 0, y: 0, width: 100, height: 50, angle: 0 };
  const state = {
    view: { centerX: 0, centerY: 0, scale: 1 },
    revision: 1,
    page: 1,
    playing: false,
    deleted: false,
    saved: 0,
    id: 7 as number | undefined,
    box,
  };
  const drawn = new Set<() => void>();
  const objects = new Set<() => void>();
  const listen = (to: Set<() => void>) => (listener: () => void) => {
    to.add(listener);
    return () => {
      to.delete(listener);
    };
  };
  const host = {
    follow: listen(drawn),
    onObjects: listen(objects),
    view: () => state.view,
    viewport: () => ({ width: 800, height: 600 }),
    revision: () => state.revision,
    page: () => ({ id: state.page, region: 0 }),
    fieldsOf: (key: string) =>
      state.deleted || (key !== '#7' && key !== 'new') ? undefined : state.box,
    isDeleted: () => state.deleted,
    saved: () => state.saved,
    idOf: () => state.id,
    keyNow: (key: string) => key,
    frameOf: () => undefined,
    focusBoard: vi.fn(),
  };
  const play = { get: () => ({ playing: state.playing }), subscribe: () => () => undefined };
  const pins = new RemarkPins(host as unknown as RemarksHost, play as unknown as BoardPlay);
  const element = (id: number): HTMLElement => {
    const made = { style: {}, offsetHeight: 100 } as unknown as HTMLElement;
    pins.attach(id, made);
    return made;
  };

  return {
    state,
    pins,
    followers: () => drawn.size,
    element,
    frame: () => {
      drawn.forEach((one) => {
        one();
      });
    },
    changed: () => {
      objects.forEach((one) => {
        one();
      });
    },
    ids: () => pins.get().pins.map((pin) => pin.remark.id),
  };
}

let served: RemarkList;
let sent: [method: string, address: string, body: unknown][];

// The server's news, of which a page with an open remark has one connection
class News {
  static open: News[] = [];
  onmessage: (() => void) | undefined;
  constructor() {
    News.open.push(this);
  }
  close(): void {
    News.open = News.open.filter((one) => one !== this);
  }
}

beforeEach(() => {
  News.open = [];
  vi.stubGlobal('EventSource', News);
  vi.stubGlobal('document', Object.assign(new EventTarget(), { hidden: false }));
  served = { rev: 0, remarks: [] };
  sent = [];
  vi.stubGlobal('fetch', (address: string, { method = 'GET', body = 'null' } = {}) => {
    sent.push([method, address, JSON.parse(body)]);
    return Promise.resolve({ ok: true, json: () => Promise.resolve(served) });
  });
});
afterEach(() => {
  remarkAsks.described(0);
  vi.unstubAllGlobals();
});

// The list as the server has it now, said by the description
const said = async (remarks: Remark[], rev = served.rev + 1): Promise<void> => {
  served = { rev, remarks };
  remarkAsks.described(rev);
  await vi.waitFor(() => {
    expect(sent.length).toBeGreaterThan(0);
  });
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

describe('pinCorner', () => {
  it('is the top right corner, the highest at the right of an object that is turned', () => {
    const box = { x: 0, y: 0, width: 100, height: 100, angle: 0 };
    expect(pinCorner(box)).toEqual({ x: 100, y: 0 });
    // A quarter turn: another corner of the object is there
    const turned = pinCorner({ ...box, angle: 0.25 });
    expect(turned.x).toBeCloseTo(100);
    expect(turned.y).toBeCloseTo(0);
  });
});

describe('clearOfBar', () => {
  it('puts a pin under the top edge of a screen whose bar it would cover', () => {
    // The screen's own, or of an object at its top
    expect(clearOfBar(100, 100)).toBe(118);
    expect(clearOfBar(110, 100)).toBe(118);
    // Lower in the screen, or far above it
    expect(clearOfBar(200, 100)).toBe(200);
    expect(clearOfBar(50, 100)).toBe(50);
  });
});

describe('RemarkPins', () => {
  it('follows the frames of the board only while the page has an open remark', async () => {
    const { state, pins, frame, followers, ids } = board();
    expect(followers()).toBe(0);
    await said([remark(1, { page: 2 }), remark(2, { settled: true })]);
    expect(followers()).toBe(0);

    // Its page opened, then left
    state.page = 2;
    pins.turned();
    expect(followers()).toBe(1);
    expect(ids()).toEqual([1]);
    state.page = 1;
    frame();
    expect(ids()).toEqual([]);
    expect(followers()).toBe(0);

    // One being written
    remarkAsks.ask({ place: { x: 1, y: 2 } });
    expect(followers()).toBe(1);
    pins.close(false);
    expect(followers()).toBe(0);
    pins.dispose();
  });

  it('shows the open ones in sight, on their object as it is now, and moves them alone', async () => {
    const { state, pins, element, frame, ids } = board();
    await said([
      remark(1, { brick: 7 }),
      remark(2, { x: 10, y: 20 }),
      remark(3, { settled: true }),
      remark(4, { page: 2 }),
      remark(5, { x: 5000 }),
      // Its bricks are not loaded: where it was saved
      remark(6, { brick: 9, box: { x: -100, y: 0, width: 50, height: 50, angle: 0 } }),
    ]);
    expect(ids()).toEqual([1, 2, 6]);
    const pin = element(1);
    expect(pin.style.transform).toBe('translate(490px, 282px)');

    const told = vi.fn();
    pins.subscribe(told);
    state.box = { ...state.box, x: 40 };
    state.revision += 1;
    frame();
    expect(pin.style.transform).toBe('translate(530px, 282px)');
    // The same size and the same corner at another zoom
    state.view = { ...state.view, scale: 2 };
    frame();
    expect(pin.style.transform).toBe('translate(670px, 282px)');
    expect(told).not.toHaveBeenCalled();
    pins.dispose();
  });

  it('hears of an answer at once, with one connection, let go when the window is hidden', async () => {
    const { pins } = board();
    expect(News.open).toHaveLength(0);
    await said([remark(1)]);
    expect(News.open).toHaveLength(1);

    const answer = { id: 9, author: 'Claude', text: 'Me', at: '2026-12-25T10:01:00.000Z' };
    const [asked] = served.remarks;
    served = { rev: 2, remarks: [remark(1, { texts: [...(asked?.texts ?? []), answer] })] };
    News.open[0]?.onmessage?.();
    await vi.waitFor(() => {
      expect(pins.get().pins[0]?.remark.texts).toHaveLength(2);
    });

    Object.assign(document, { hidden: true });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(News.open).toHaveLength(0);
    Object.assign(document, { hidden: false });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(News.open).toHaveLength(1);
    pins.dispose();
    expect(News.open).toHaveLength(0);
  });

  it('hides them in a Play, and one whose object is deleted until an undo gives it back', async () => {
    const { state, pins, frame, changed, ids } = board();
    await said([remark(1, { brick: 7 })]);
    state.playing = true;
    state.revision += 1;
    frame();
    expect(ids()).toEqual([]);
    state.playing = false;
    state.deleted = true;
    state.revision += 1;
    frame();
    expect(ids()).toEqual([]);

    // Saved again: the list is read without waiting for the next description
    sent = [];
    state.deleted = false;
    state.saved = 5;
    changed();
    expect(sent).toHaveLength(1);
    state.revision += 1;
    frame();
    expect(ids()).toEqual([1]);
    pins.dispose();
  });

  it('pins a new one once its object is saved, its thread then open, and settles it', async () => {
    remarkAsks.ask({ place: { x: 1, y: 2, key: 'new' } });
    // Pins made again before it is written, as React does in development, still have it
    board().pins.dispose();
    const { state, pins, ids } = board();
    state.id = undefined;
    expect(pins.get().writing).toEqual({ x: 1, y: 2, key: 'new' });
    served = { rev: 4, remarks: [remark(3, { brick: 7 })] };
    const saying = pins.say('Who?');
    expect(sent).toEqual([]);
    state.id = 7;
    await saying;
    expect(sent).toEqual([['POST', '/v1/remarks', { page: 1, brick: 7, text: 'Who?' }]]);
    expect(pins.get().writing).toBeUndefined();
    expect(pins.get().open?.id).toBe(3);

    served = { rev: 5, remarks: [remark(3, { brick: 7, settled: true })] };
    await pins.settle(3, true);
    expect(ids()).toEqual([]);
    // Asked for from the search, it shows again with its thread
    remarkAsks.ask({ open: 3 });
    expect(ids()).toEqual([3]);
    pins.dispose();
  });
});

describe('the search', () => {
  it('lists the remarks for their name alone, the settled ones apart', () => {
    expect(['rema', 'Remarks', 'remark'].every(asksRemarks)).toBe(true);
    expect(['rem', 'remarkable', 'plan'].some(asksRemarks)).toBe(false);
    const box = { x: 1, y: 2, width: 3, height: 4, angle: 0 };
    const groups = remarkRows([
      remark(1, { settled: true }),
      remark(2, { brick: 7, on: 'Judge', box, page: 4 }),
    ]);
    expect(groups.map(({ name }) => name)).toEqual(['Open remarks', 'Settled remarks']);
    expect(groups[0]?.rows[0]).toMatchObject({
      label: 'Remark 2',
      under: 'Judge · The plan',
      pick: { page: 4, remark: 2, box },
    });
    expect(remarkRows([])).toEqual([]);
  });
});
