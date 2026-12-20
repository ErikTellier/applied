// What the shell shows (docs/specs/interface-shell.md, criteria 3 and 4): the store notifies
// once a value changed, never for the same; the zoom rounded to the percent; the saving's state
// from the queue's signals.
import {
  parseZoomPercent,
  saveStateOf,
  ShellStore,
  zoomPercent,
} from '../../src/board/shell-store.js';
import { boardNotebook } from '../../src/board/notebook.js';

const initial = {
  tool: 'select' as const,
  zoom: 100,
  save: 'saved' as const,
  empty: false,
  title: 'My notebook',
  uiHidden: false,
  hasSelection: false,
  unreadable: false,
  library: 'closed' as const,
  notebook: boardNotebook('My notebook'),
  page: 1,
  canBack: false,
  canForward: false,
  hidden: 0,
  saves: 0,
};

describe('ShellStore', () => {
  it('notifies once a value changed, keeping the same state while none did', () => {
    const store = new ShellStore(initial);
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const first = store.get();

    store.set({ zoom: 100, tool: 'select' });
    expect(listener).not.toHaveBeenCalled();
    expect(store.get()).toBe(first);

    store.set({ zoom: 125 });
    expect(listener).toHaveBeenCalledOnce();
    expect(store.get()).toEqual({ ...initial, zoom: 125 });

    unsubscribe();
    store.set({ tool: 'hand' });
    expect(listener).toHaveBeenCalledOnce();
  });

  it('notifies a zoom of 60 frames once per rounded percent', () => {
    const store = new ShellStore(initial);
    const listener = vi.fn();
    store.subscribe(listener);

    // From 100 % to 102%, by 60 small steps
    for (let frame = 1; frame <= 60; frame++) {
      store.set({ zoom: zoomPercent(1 + (0.02 * frame) / 60) });
    }

    expect(listener).toHaveBeenCalledTimes(2);
  });
});

describe('saveStateOf', () => {
  it('says saved, saving, offline, then failed first', () => {
    expect(saveStateOf(0, false, false, false)).toBe('saved');
    expect(saveStateOf(3, false, false, false)).toBe('saving');
    expect(saveStateOf(3, true, false, false)).toBe('offline');
    expect(saveStateOf(0, false, true, false)).toBe('offline');
    expect(saveStateOf(0, true, true, true)).toBe('failed');
  });
});

describe('parseZoomPercent (zoom-menu.md, functionality 2)', () => {
  it('reads a percent, with or without its sign, a comma or a point', () => {
    expect(parseZoomPercent('250')).toBe(2.5);
    expect(parseZoomPercent(' 250 % ')).toBe(2.5);
    expect(parseZoomPercent('62,5%')).toBe(0.625);
    expect(parseZoomPercent('12.5')).toBe(0.125);
  });

  it('refuses what is not a positive number', () => {
    expect(parseZoomPercent('abc')).toBeUndefined();
    expect(parseZoomPercent('')).toBeUndefined();
    expect(parseZoomPercent('0')).toBeUndefined();
    expect(parseZoomPercent('-50')).toBeUndefined();
  });
});
