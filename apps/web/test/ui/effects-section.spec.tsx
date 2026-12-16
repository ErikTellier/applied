// @vitest-environment jsdom
// The Effects section (docs/specs/inspector-looks.md, items 9 to 12): + adds a drop shadow over the
// others, four at most, and replaces lists that differ; a row's kind, its settings, its eye, its −;
// its order by the arrows and by a drag; nothing in Simplified.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Effect } from '@applied/contracts/style-more';
import type { EffectsState } from '../../src/board/effect-edits.js';
import type { InspectorState } from '../../src/board/inspector-state.js';
import { EffectsSection } from '../../src/ui/inspector/effects-section.js';
import { setMode } from '../../src/ui/shell/mode.js';

beforeEach(() => {
  setMode('advanced');
});

afterEach(() => {
  cleanup();
});

const ALL: EffectsState['kinds'] = ['drop', 'inner', 'layer', 'background'];
const DROP: Effect = { kind: 'drop', x: 1, y: 2, blur: 3, spread: 4, color: 0, opacity: 50 };
const LAYER: Effect = { kind: 'layer', blur: 6 };

function shown(list: EffectsState['list'], kinds = ALL) {
  const set = vi.fn();
  render(<EffectsSection state={{ effects: { list, kinds } } as InspectorState} set={set} />);
  return set;
}

const press = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const type = (name: string, text: string): void => {
  const field = screen.getByRole('textbox', { name });
  fireEvent.change(field, { target: { value: text } });
  fireEvent.keyDown(field, { key: 'Enter' });
};
const rows = (): (string | null)[] =>
  screen.getAllByRole('listitem').map((row) => row.getAttribute('aria-label'));

describe('EffectsSection', () => {
  it('offers + alone without any effect, which gives the Medium shadow', () => {
    const set = shown([]);
    expect(screen.queryAllByRole('listitem')).toHaveLength(0);
    press('Add an effect');
    expect(set).toHaveBeenCalledWith([
      expect.objectContaining({ kind: 'drop', y: 4, blur: 12, rgba: 0x1d2126ff, opacity: 15 }),
    ]);
  });

  it('lists the highest first, + adding over it, four at most', () => {
    const set = shown([DROP, LAYER, DROP]);
    expect(rows()).toEqual(['Drop shadow 2', 'Layer blur', 'Drop shadow']);
    press('Add an effect');
    expect(set.mock.calls[0]?.[0]).toHaveLength(4);
    expect((set.mock.calls[0]?.[0] as Effect[])[3]?.kind).toBe('drop');
    cleanup();

    const none = shown([DROP, DROP, DROP, DROP]);
    press('Add an effect');
    expect(none).not.toHaveBeenCalled();
  });

  it('says Mixed for lists that differ, which + replaces', () => {
    const set = shown('mixed');
    expect(screen.getByText(/^Mixed/)).toBeTruthy();
    press('Add an effect');
    expect(set.mock.calls[0]?.[0]).toHaveLength(1);
  });

  it('sets a shadow’s colour’s opacity, its offsets, its blur and its spread, within their ranges', () => {
    const set = shown([DROP]);
    const last = (): unknown => (set.mock.lastCall?.[0] as Effect[])[0];
    type('Shadow X', '-200');
    expect(last()).toMatchObject({ x: -64, y: 2 });
    type('Shadow blur', '90');
    expect(last()).toMatchObject({ blur: 64 });
    type('Shadow spread', '-40');
    expect(last()).toMatchObject({ spread: -32 });
    type('Shadow colour opacity', '30');
    expect(last()).toMatchObject({ opacity: 30 });
  });

  it('changes an effect’s kind, a blur of each kind once', () => {
    const set = shown([LAYER, DROP]);
    press('Drop shadow: 1, 2, 3');
    expect(screen.queryByRole('menuitemradio', { name: 'Layer blur' })).toBeNull();
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Inner shadow' }));
    expect(set).toHaveBeenCalledWith([LAYER, expect.objectContaining({ kind: 'inner', x: 1 })]);
  });

  it('gives a shadow a preset', () => {
    const set = shown([DROP]);
    press('Drop shadow: 1, 2, 3');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Large shadow' }));
    expect(set).toHaveBeenCalledWith([
      expect.objectContaining({ kind: 'drop', y: 12, blur: 32, opacity: 20 }),
    ]);
  });

  it('hides an effect, shows it and takes it away', () => {
    const set = shown([LAYER, { ...DROP, hidden: true }]);
    press('Hide Layer blur');
    expect(set.mock.lastCall?.[0]).toMatchObject([{ kind: 'layer', hidden: true }, {}]);
    press('Show Drop shadow');
    expect(set.mock.lastCall?.[0]).toMatchObject([{}, { kind: 'drop', hidden: false }]);
    press('Remove Layer blur');
    expect(set.mock.lastCall?.[0]).toMatchObject([{ kind: 'drop' }]);
  });

  it('moves an effect by the arrows, up the list being over the others', () => {
    const set = shown([LAYER, DROP]);
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Layer blur' }), { key: 'ArrowUp' });
    expect(set.mock.lastCall?.[0]).toMatchObject([{ kind: 'drop' }, { kind: 'layer' }]);
    set.mockClear();
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move Layer blur' }), {
      key: 'ArrowDown',
    });
    expect(set).not.toHaveBeenCalled();
  });

  it('opens one row’s settings at a time', () => {
    shown([LAYER, DROP]);
    expect(screen.queryAllByRole('textbox')).toHaveLength(0);
    press('Layer blur settings');
    expect(screen.getByRole('textbox', { name: 'Blur' })).toBeTruthy();
    press('Drop shadow settings');
    expect(screen.queryByRole('textbox', { name: 'Blur' })).toBeNull();
    expect(screen.getByRole('textbox', { name: 'Shadow spread' })).toBeTruthy();
  });

  it('has no spread for an icon, whose silhouette takes none', () => {
    shown([DROP], ['drop']);
    expect(screen.queryByRole('textbox', { name: 'Shadow spread' })).toBeNull();
  });

  it('is not in Simplified', () => {
    setMode('simplified');
    shown([DROP]);
    expect(screen.queryByRole('region', { name: 'Effects' })).toBeNull();
  });
});
