// @vitest-environment jsdom
// The page's settings in its panel (docs/specs/page-settings.md): each section's changes, given
// whole for their setting; the page's colours first in a colour's picker, under the page's name; its
// text styles in place of the default ones in the Text section's menu.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { fontOf } from '@applied/contracts/brick';
import { NO_SETTINGS, type PageSettings } from '../../src/api/notebook.js';
import { GRID_LINES } from '../../src/board/page-look.js';
import type { InspectorState } from '../../src/board/inspector-state.js';
import { PageDesignContext } from '../../src/ui/page-design.js';
import { ColourRow } from '../../src/ui/inspector/controls.js';
import { PageSettingsSections } from '../../src/ui/inspector/page-settings.js';
import { TextStyleMenu } from '../../src/ui/inspector/text-styles.js';
import { setMode } from '../../src/ui/shell/mode.js';

const BRAND = { name: 'Brand', rgba: 0x2563ebff };
const INK = { name: 'Ink', rgba: 0x0f172aff };
const H1 = { name: 'H1', font: fontOf(0, 2), size: 32, lineHeight: 120 };
const BODY = { name: 'Text', font: 0, size: 14, lineHeight: 0 };

beforeEach(() => {
  setMode('advanced');
});

afterEach(() => {
  cleanup();
});

function shown(settings: Partial<PageSettings> = {}) {
  const set = vi.fn();
  const onAgents = vi.fn();
  render(
    <PageSettingsSections
      settings={{ ...NO_SETTINGS, ...settings }}
      set={set}
      agents="read"
      onAgents={onAgents}
    />,
  );
  return { set, onAgents };
}
const press = (name: string): void => {
  fireEvent.click(screen.getByRole('button', { name }));
};
const type = (name: string, value: string): void => {
  const field = screen.getByRole('textbox', { name });
  fireEvent.change(field, { target: { value } });
  fireEvent.keyDown(field, { key: 'Enter' });
};

describe('PageSettingsSections', () => {
  it('offers no Dark on a page always light, a database', () => {
    const settings = {
      settings: NO_SETTINGS,
      set: vi.fn(),
      agents: 'read' as const,
      onAgents: vi.fn(),
    };
    const { rerender } = render(<PageSettingsSections {...settings} />);
    expect(screen.getByRole('switch', { name: 'Dark' })).toBeTruthy();
    rerender(<PageSettingsSections {...settings} light />);
    expect(screen.queryByRole('switch', { name: 'Dark' })).toBeNull();
    expect(screen.getByRole('region', { name: 'Background' })).toBeTruthy();
  });

  it('reads a page without settings: the default background, dots of 20, no snap', () => {
    const { set } = shown();
    expect(
      screen.getByRole('button', { name: 'Background: F8F9FA, choose a colour' }),
    ).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Default background' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Dots' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: 'Grid size' }).value).toBe('20');
    expect(
      screen.getByRole('switch', { name: 'Snap to the grid' }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(set).not.toHaveBeenCalled();
  });

  it('sets a background, always opaque, and gives the default back', () => {
    const { set } = shown({ background: 0xffffffff });
    press('Background: FFFFFF, choose a colour');
    expect(screen.queryByRole('slider', { name: 'Opacity' })).toBeNull();
    type('Hex', '#0F172A80');
    expect(set).toHaveBeenLastCalledWith({ background: 0x0f172aff });
    press('Default background');
    expect(set).toHaveBeenLastCalledWith({ background: 0 });
  });

  it('sets the grid, its step held to 4 to 128, and the snap', () => {
    const { set } = shown();
    press('Lines');
    expect(set).toHaveBeenLastCalledWith({ grid: GRID_LINES });
    type('Grid size', '8');
    expect(set).toHaveBeenLastCalledWith({ gridStep: 8 });
    type('Grid size', '2');
    expect(set).toHaveBeenLastCalledWith({ gridStep: 4 });
    fireEvent.click(screen.getByRole('switch', { name: 'Snap to the grid' }));
    expect(set).toHaveBeenLastCalledWith({ snap: true });
  });

  it('adds, names, recolours, moves and removes a colour', () => {
    const { set } = shown({ colours: [BRAND, INK] });
    press('Add a colour');
    expect(set).toHaveBeenLastCalledWith({
      colours: [BRAND, INK, { name: 'Colour 3', rgba: 0x2563ebff }],
    });
    press('Brand, 2563EB');
    type('Colour name', ' Accent ');
    expect(set).toHaveBeenLastCalledWith({ colours: [{ ...BRAND, name: 'Accent' }, INK] });
    type('Hex', '#FF0000');
    expect(set).toHaveBeenLastCalledWith({ colours: [{ ...BRAND, rgba: 0xff0000ff }, INK] });
    press('Move later');
    expect(set).toHaveBeenLastCalledWith({ colours: [INK, BRAND] });
    press('Remove');
    // The popover followed the entry to its new place
    expect(set).toHaveBeenLastCalledWith({ colours: [BRAND] });
  });

  it('adds and edits a text style', () => {
    const { set } = shown({ textStyles: [H1] });
    press('Add a text style');
    expect(set).toHaveBeenLastCalledWith({
      textStyles: [H1, { name: 'Style 2', font: 0, size: 16, lineHeight: 0 }],
    });
    press('H1, Inter · 32 · Semibold · 120 %');
    press('Family: Inter');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Caveat' }));
    expect(set).toHaveBeenLastCalledWith({ textStyles: [{ ...H1, font: fontOf(3, 2) }] });
    type('Style size', '40');
    expect(set).toHaveBeenLastCalledWith({ textStyles: [{ ...H1, size: 40 }] });
    press('Style line height presets');
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Style line height Default' }));
    expect(set).toHaveBeenLastCalledWith({ textStyles: [{ ...H1, lineHeight: 0 }] });
  });

  it('holds no more than 24 colours and 12 styles', () => {
    const { set } = shown({
      colours: Array.from({ length: 24 }, () => BRAND),
      textStyles: Array.from({ length: 12 }, () => H1),
    });
    press('Add a colour');
    press('Add a text style');
    expect(set).not.toHaveBeenCalled();
  });

  it('shows what agents may do, and opens their panel', () => {
    const { onAgents } = shown();
    press('Read only');
    expect(onAgents).toHaveBeenCalledTimes(1);
  });
});

describe('a page with colours and text styles', () => {
  const design = {
    title: 'Checkout flow',
    colours: [BRAND, { name: 'White', rgba: 0xffffffff }],
    textStyles: [BODY, H1],
    applyTextStyle: vi.fn(),
  };

  it('offers its colours first in a picker, under its name', () => {
    const set = vi.fn();
    render(
      <PageDesignContext value={design}>
        <ColourRow
          label="Fill"
          field="fill"
          value={1}
          entries={[{ name: 'white', color: '#FFFFFF' }]}
          palette="Fill colors"
          prefix="Fill"
          set={set}
        />
      </PageDesignContext>,
    );
    fireEvent.click(screen.getByRole('button', { name: /^Fill: / }));
    const picker = screen.getByRole('group', { name: 'Fill colours' });
    const groups = within(picker)
      .getAllByRole('group')
      .map((group) => group.getAttribute('aria-label'));
    expect(groups[0]).toBe('Colours of Checkout flow');
    expect(groups[1]).toBe('Fill colors');
    expect(picker.textContent.startsWith('Checkout flow')).toBe(true);
    // The theme's white is stored as the theme's
    fireEvent.click(screen.getByRole('button', { name: 'Fill White' }));
    expect(set).toHaveBeenCalledWith(0);
  });

  it('offers its text styles in place of the default ones', () => {
    const menu = (state: Partial<InspectorState>) => (
      <PageDesignContext value={design}>
        <TextStyleMenu
          state={{ fontFamily: 0, fontWeight: 0, lineHeight: 0, ...state } as InspectorState}
        >
          <span>Default styles</span>
        </TextStyleMenu>
      </PageDesignContext>
    );
    const { rerender } = render(menu({ textPx: 14 }));
    expect(screen.queryByText('Default styles')).toBeNull();
    press('Text style: Text');
    fireEvent.click(screen.getByRole('menuitemradio', { name: /^H1/ }));
    expect(design.applyTextStyle).toHaveBeenCalledWith(H1);
    rerender(menu({ textPx: 32, fontWeight: 2, lineHeight: 120 }));
    expect(screen.getByRole('button', { name: 'Text style: H1' })).toBeTruthy();
    rerender(menu({ textPx: 33 }));
    expect(screen.getByRole('button', { name: 'Text style: None' })).toBeTruthy();
    rerender(menu({ textPx: 'mixed' }));
    expect(screen.getByRole('button', { name: 'Text style: Mixed' })).toBeTruthy();
  });

  it('keeps the default styles on a page without any', () => {
    render(
      <TextStyleMenu state={{ textPx: 14 } as InspectorState}>
        <span>Default styles</span>
      </TextStyleMenu>,
    );
    expect(screen.getByText('Default styles')).toBeTruthy();
  });
});
