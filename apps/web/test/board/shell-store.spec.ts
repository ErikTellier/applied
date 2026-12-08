// What the shell shows (docs/specs/interface-shell.md, criteria 3 and 4): the store notifies
// once a value changed, never for the same; the zoom rounded to the percent; the saving's state
// from the queue's signals.
import { saveStateOf, ShellStore, zoomPercent } from '../../src/board/shell-store.js';

const initial = {
  tool: 'select' as const,
  zoom: 100,
  save: 'saved' as const,
  empty: false,
  title: 'Tableau sans titre',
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

    // From 100 % to 102 %, by 60 small steps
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
