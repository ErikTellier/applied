// @vitest-environment jsdom
// "Add a setting" (docs/specs/one-simple-app.md, items 6 and 7): every control the Advanced mode showed,
// recorded for each kind of object before the mode was removed (advanced-controls.json), is still reached,
// by the field or without it; each setting of the table is found by its name and shows its control; a
// setting past its default is shown without being asked for; and what is asked is forgotten with the
// selection.
import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import type {
  ArrowInspectorState,
  InspectorState,
  ShownInspector,
} from '../../src/board/inspector-state.js';
import { Inspector } from '../../src/ui/inspector/index.js';
import { PageSettingsSections } from '../../src/ui/inspector/page-settings.js';
import { PlayContext } from '../../src/ui/inspector/play-context.js';
import { PAGE_SETTINGS, SELECTION_SETTINGS } from '../../src/ui/inspector/settings-table.js';
import { findSettings, WithSettings } from '../../src/ui/inspector/settings.js';
import { NO_SETTINGS } from '../../src/api/notebook.js';
import { askSetting } from '../../src/ui/inspector/ask-setting.js';
import { settingsFound } from '../../src/ui/shell/chosen-settings.js';
import { ask, askAll } from './ask-settings.js';
import recorded from './advanced-controls.json';
import { ARROW, BOX, STATES } from './inspector-states.js';

afterEach(cleanup);

// A box without a fill nor a stroke, which are then settings to add
const BARE: InspectorState = {
  ...BOX,
  opacity: 0,
  borderWidth: 0,
  looks: BOX.looks && { ...BOX.looks, fills: [], plain: false, opacity: 100 },
};

// The switch between the modes and Play's button, which the panel has no more; the button that opened the
// padding side by side, now a setting; and a pencil stroke's width typed, which only took the nearest of
// the three its icons give
const GONE = new Set(['Advanced mode (Ctrl+Shift+A)', 'Play (Ctrl+Alt+P)', 'Padding by side']);
const THREE_WIDTHS = ['Stroke width', 'Stroke width presets'];

const LINKED = {
  playing: false,
  size: 'fit',
  canBack: false,
  selected: {
    id: 1,
    frames: () => [],
    pages: [],
    frame: true,
    first: false,
    scroll: 'none',
    stay: 'none',
    variants: [],
  },
};
const PLAY = { subscribe: () => () => undefined, get: () => LINKED, start: vi.fn() } as never;

function panel(state: InspectorState | ArrowInspectorState, about = '#1'): ReactElement {
  return (
    <PlayContext value={PLAY}>
      <Inspector
        about={about}
        state={state}
        onEdit={vi.fn()}
        onStyle={vi.fn()}
        onPainted={vi.fn()}
        onPictureFill={vi.fn()}
        onMoveToPage={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        onAlign={vi.fn()}
        onDistribute={vi.fn()}
        onGroup={vi.fn()}
        onLock={vi.fn()}
        onOriginalProportions={vi.fn()}
        onReplaceIcon={vi.fn()}
        onPortal={vi.fn()}
        onCopyLink={vi.fn()}
        onCrop={vi.fn()}
        orderable={() => ({ front: true, forward: true, backward: true, back: true })}
        onDone={vi.fn()}
      />
    </PlayContext>
  );
}

const page = (
  <WithSettings about="1" settings={PAGE_SETTINGS} of={{ settings: NO_SETTINGS, frames: 1 }}>
    <PageSettingsSections settings={NO_SETTINGS} set={vi.fn()} onAgents={vi.fn()} />
  </WithSettings>
);

describe('a small table', () => {
  it('offers its own settings and its layout, nothing of a box', () => {
    const of = { state: STATES['table'] as InspectorState, actions: {} as never };
    const names = SELECTION_SETTINGS.filter((one) => one.applies(of)).map(({ name }) => name);
    expect(names).toEqual([
      'Cell fill',
      'Column alignment',
      'Text size',
      'Text colour',
      'Lines colour',
      'Position',
      'Names of the colours',
    ]);
    expect(settingsFound({ of, desk: undefined }, 'table align')).toEqual(['Column alignment']);
  });
});

describe('every setting of the Advanced mode', () => {
  it.each(Object.entries(STATES))('is reached for: %s', (name, state) => {
    render(panel(state));
    const reached = askAll();
    const before = (recorded as Record<string, string[]>)[name] ?? [];
    const gone = new Set([...GONE, ...(name === 'stroke' ? THREE_WIDTHS : [])]);

    if (name === 'stroke') {
      expect([...reached]).toEqual(expect.arrayContaining(['Thin', 'Medium', 'Thick']));
    }

    expect(before.length).toBeGreaterThan(0);
    expect(before.filter((one) => !gone.has(one) && !reached.has(one))).toEqual([]);
  });

  it('is reached for the page', () => {
    render(page);
    const reached = askAll();

    expect(recorded.page.filter((one) => !reached.has(one))).toEqual([]);
  });

  it('is found by its name, and gives the keyboard to its control', () => {
    const tried = new Set<string>();

    for (const state of [...Object.values(STATES), BARE]) {
      const of = {
        state,
        actions: { onStyle: vi.fn(), onCrop: vi.fn(), onCopyLink: vi.fn() } as never,
        links: LINKED.selected as never,
      };

      for (const one of SELECTION_SETTINGS) {
        if (!one.applies(of) || tried.has(one.name)) {
          continue;
        }

        tried.add(one.name);
        render(panel(state));
        ask(one.name);

        if (one.control !== '') {
          const focused = document.activeElement;
          const name = focused?.getAttribute('aria-label') ?? focused?.textContent ?? '';
          expect(`${one.name}: ${name}`).toContain(`${one.name}: ${one.control}`);
        }

        cleanup();
      }
    }

    expect(SELECTION_SETTINGS.map((one) => one.name).filter((name) => !tried.has(name))).toEqual(
      [],
    );
  });
});

describe('Add a setting', () => {
  it.each([
    ['rotate', 'Angle'],
    ['border', 'Stroke'],
    ['shadow', 'Shadow'],
    ['transparent', 'Opacity'],
    ['fuzzy', 'Blur'],
    ['hexadecimal', 'Colour code'],
  ])('finds by the word %s', (word, name) => {
    expect(
      findSettings(SELECTION_SETTINGS, word)
        .map((one) => one.name)
        .join(),
    ).toContain(name);
  });

  it('shows a setting past its default without being asked', () => {
    const { rerender } = render(panel(BOX));
    expect(screen.queryByRole('textbox', { name: 'Angle' })).toBeNull();

    rerender(panel({ ...BOX, angle: 30 }));
    expect(screen.getByRole('textbox', { name: 'Angle' })).toBeDefined();
  });

  it('forgets what was asked for another object', () => {
    const { rerender } = render(panel(BOX));
    ask('Angle');
    expect(screen.getByRole('textbox', { name: 'Angle' })).toBeDefined();

    rerender(panel(BOX, '#2'));
    expect(screen.queryByRole('textbox', { name: 'Angle' })).toBeNull();
  });

  it('draws no section without a setting in it, and no two switches of a mode', () => {
    render(panel(ARROW));
    expect(screen.queryByRole('button', { name: /Advanced/u })).toBeNull();

    for (const section of screen.getAllByRole('region')) {
      expect(section.querySelector('button, input, select')).not.toBeNull();
    }
  });
});

describe('Ctrl+K', () => {
  it('finds the settings of what is chosen by the same words, none when it is locked', () => {
    const chosen = (state: ShownInspector) => ({
      of: { state, actions: {} as never },
      desk: undefined,
    });
    expect(settingsFound(chosen(BOX), 'rotate')).toEqual(['Angle']);
    expect(settingsFound(chosen(BOX), ' ')).toEqual([]);
    expect(settingsFound(chosen({ ...BOX, locked: true }), 'rotate')).toEqual([]);
    expect(settingsFound(undefined, 'rotate')).toEqual([]);
  });

  it('has the panel show the setting asked for, open already or opened for it', () => {
    askSetting('Angle');
    render(panel(BOX));
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Angle');
    expect(screen.queryByRole('textbox', { name: 'Opacity' })).toBeNull();
    act(() => {
      askSetting('Opacity');
    });
    expect(screen.getByRole('textbox', { name: 'Opacity' })).toBe(document.activeElement);
  });
});
