// @vitest-environment jsdom
// The inspector's Insert mode (docs/specs/icon-sets.md, Key functionality 1 to 3): the search
// focused, the Icons tab opening on the suggestions, searching as each key is pressed and counting
// what it finds; every category under its title, and Other; a click picking an icon and keeping it in Recent, from any set; the
// arrows and Enter picking with the keyboard; ←, × and Escape going back; an icon dragged carrying
// its name; the tabs, a logo drawn filled in its colour and a cloud icon from its picture, a set
// not installed showing its empty state; the inspector showing Insert instead of the selection.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ICON_DRAG_TYPE, iconSetOf } from '../../src/board/icon-set.js';
import type { AnyIconSet, CloudSetId, IconSetId } from '../../src/ui/shell/icon-sets-source.js';
import { InsertPanel } from '../../src/ui/shell/insert-panel.js';
import { InspectorPanel } from '../../src/ui/shell/inspector-panel.js';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const ICONS = iconSetOf({
  version: 'test',
  licence: 'ISC License',
  categories: ['Development', 'People'],
  icons: [
    ['cloud', [], [0]],
    ['database', ['storage'], [0]],
    ['hard-drive', ['storage'], [0]],
    ['server', [], [0]],
    ['user', ['person'], [1]],
    ['users', ['people'], [1]],
  ].map(([n, t, c]) => ({
    n: n as string,
    t: t as string[],
    c: c as number[],
    d: ['M4 4h16'],
  })),
});

// A set of the shape the sets' API gives, its icons found by name
function setOf(data: Omit<AnyIconSet, 'byName'>): AnyIconSet {
  return { ...data, byName: new Map(data.icons.map((icon) => [icon.n, icon])) };
}

const LOGOS = setOf({
  version: 'test',
  licence: 'CC0',
  categories: ['Databases', 'Languages'],
  icons: [
    { n: 'logo-postgresql', title: 'PostgreSQL', hex: '4169E1', d: 'M1 1h22v22H1z', c: [0], t: [] },
    { n: 'logo-python', title: 'Python', hex: '3776AB', d: 'M2 2h20v20H2z', c: [1], t: [] },
    { n: 'logo-zig', title: 'Zig', hex: 'F7A41D', d: 'M3 3h18v18H3z', c: [], t: [] },
  ],
});

const AWS = setOf({
  version: 'test',
  licence: 'AWS terms',
  categories: ['Compute'],
  icons: [{ n: 'aws-lambda', title: 'Lambda', svg: '<svg/>', c: [0], t: [] }],
});

async function shown({
  sets = { icons: ICONS as unknown as AnyIconSet },
  installed = [],
  mode = 'add',
}: {
  sets?: Partial<Record<IconSetId, AnyIconSet>>;
  installed?: CloudSetId[];
  mode?: 'add' | 'replace';
} = {}) {
  const calls = { onPick: vi.fn(), onBack: vi.fn() };
  const load = (id: IconSetId): Promise<AnyIconSet | null> => Promise.resolve(sets[id] ?? null);
  render(<InsertPanel mode={mode} load={load} installed={installed} {...calls} />);
  await settle();

  return calls;
}

// The sets' promises answered, and what they set shown
async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

const cells = (): string[] =>
  [...document.querySelectorAll('.icon-cell')].map(
    (button) => button.getAttribute('data-icon') ?? '',
  );

const tab = (name: string) => screen.getByRole('tab', { name });

// An icon's first button: the icons suggested are also in their category, further down
function first(name: string): HTMLElement {
  const [button] = screen.getAllByRole('button', { name });

  if (!button) {
    throw new Error(`No button ${name}`);
  }

  return button;
}

describe('InsertPanel', () => {
  it('opens on Icons, the search focused, the suggestions, and searches as each key is pressed', async () => {
    await shown();
    const search = screen.getByRole('textbox', { name: 'Search icons' });
    expect(document.activeElement).toBe(search);
    expect(tab('Icons').getAttribute('aria-selected')).toBe('true');
    // In SUGGESTED_ICONS' order, then each category by name: no chip to choose first
    expect(cells()).toEqual([
      ...['database', 'server', 'cloud', 'user', 'users', 'hard-drive'],
      ...['cloud', 'database', 'hard-drive', 'server'],
      ...['user', 'users'],
    ]);
    expect(screen.getByText('Suggested for diagrams')).toBeTruthy();
    expect(screen.getByText('6 icons').title).toBe('ISC License');
    expect(screen.getByText('Lucide, ISC licence')).toBeTruthy();

    fireEvent.change(search, { target: { value: 'stor' } });
    expect(cells()).toEqual(['database', 'hard-drive']);
    expect(screen.getByText('2 of 6')).toBeTruthy();

    fireEvent.change(search, { target: { value: 'zebra' } });
    expect(cells()).toEqual([]);
    expect(screen.getByText(/No icon matches “zebra”/u)).toBeTruthy();
  });

  it('shows every category under its title, with its count, and no chips', async () => {
    await shown();
    expect(screen.queryByRole('group', { name: 'Categories' })).toBeNull();
    const titles = [...document.querySelectorAll('.icon-section')].map(
      (title) => title.textContent,
    );
    expect(titles).toEqual(['Suggested for diagrams', 'Development4', 'People2']);
  });

  it('picks an icon clicked, and shows it in Recent', async () => {
    const calls = await shown();
    expect(screen.queryByText('Recent')).toBeNull();
    fireEvent.click(first('server'));
    expect(calls.onPick).toHaveBeenCalledWith('server');

    expect(screen.getByText('Recent', { selector: '.icon-section span' })).toBeTruthy();
    expect(cells()[0]).toBe('server');
  });

  it('moves with the arrows, picks with Enter and goes back with Escape, ← and ×', async () => {
    const calls = await shown();
    const search = screen.getByRole('textbox', { name: 'Search icons' });
    fireEvent.keyDown(search, { key: 'ArrowRight' });
    fireEvent.keyDown(search, { key: 'ArrowRight' });
    fireEvent.keyDown(search, { key: 'ArrowLeft' });
    expect(
      screen.getAllByRole('button', { name: 'server' })[0]?.getAttribute('aria-selected'),
    ).toBe('true');

    fireEvent.keyDown(search, { key: 'Enter' });
    expect(calls.onPick).toHaveBeenCalledWith('server');

    fireEvent.keyDown(search, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to the selection' }));
    fireEvent.click(screen.getByRole('button', { name: 'Close (Esc)' }));
    expect(calls.onBack).toHaveBeenCalledTimes(3);
  });

  it('gives an icon dragged its name', async () => {
    await shown();
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      effectAllowed: 'none',
    };
    fireEvent.dragStart(first('user'), { dataTransfer });
    expect(data.get(ICON_DRAG_TYPE)).toBe('user');
  });

  it('shows Logos and Cloud not installed: their empty states, the providers saying so', async () => {
    await shown();
    fireEvent.click(tab('Logos'));
    await settle();
    expect(tab('Logos').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('textbox', { name: 'Search logos' })).toBeTruthy();
    expect(screen.getByText('Logos aren’t installed yet.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: 'Categories' })).toBeNull();

    fireEvent.click(tab('Cloud'));
    await settle();
    expect(screen.getByRole('textbox', { name: 'Search cloud services' })).toBeTruthy();
    const providers = screen.getByRole('group', { name: 'Providers' });
    expect(within(providers).getAllByText('Not installed')).toHaveLength(4);
    expect(screen.getByText('Cloud icons for AWS aren’t installed yet.')).toBeTruthy();
    fireEvent.click(within(providers).getByRole('button', { name: /Kubernetes/u }));
    await settle();
    expect(screen.getByText('Cloud icons for Kubernetes aren’t installed yet.')).toBeTruthy();
  });

  it('draws a logo filled in its colour, a cloud icon from its picture, Recent from any set', async () => {
    await shown({
      sets: { icons: ICONS, logos: LOGOS, 'cloud-aws': AWS },
      installed: ['cloud-aws'],
    });
    fireEvent.click(tab('Logos'));
    await settle();
    expect(screen.getByText('3 logos')).toBeTruthy();
    // The logos in no category, most of them, come last under Other
    const titles = [...document.querySelectorAll('.icon-section')].map(
      (title) => title.textContent,
    );
    expect(titles).toEqual(['Databases1', 'Languages1', 'Other1']);
    expect(screen.getByRole('button', { name: 'Zig' })).toBeTruthy();
    const postgres = screen.getByRole('button', { name: 'PostgreSQL' });
    expect(postgres.querySelector('path')?.closest('svg')?.getAttribute('fill')).toBe('#4169E1');
    expect(within(postgres).getByText('PostgreSQL')).toBeTruthy();
    fireEvent.click(postgres);

    fireEvent.click(tab('Cloud'));
    await settle();
    const providers = screen.getByRole('group', { name: 'Providers' });
    expect(within(providers).getAllByText('Not installed')).toHaveLength(3);
    const lambda = screen.getByRole('button', { name: 'Lambda' });
    expect(lambda.querySelector('img')?.getAttribute('src')).toBe(
      `data:image/svg+xml,${encodeURIComponent('<svg/>')}`,
    );

    // The logo placed is in Recent on every tab
    fireEvent.click(tab('Icons'));
    expect(cells()[0]).toBe('logo-postgresql');
  });
});

describe('InspectorPanel with Insert', () => {
  it('shows Insert instead of the page or the selection', async () => {
    const onBack = vi.fn();
    render(
      <InspectorPanel
        selection={undefined}
        page={undefined}
        notebook={{ sections: [], pages: [] }}
        onEdit={vi.fn()}
        onMoveToPage={vi.fn()}
        onDelete={vi.fn()}
        onOrder={vi.fn()}
        orderable={() => ({ front: false, forward: false, backward: false, back: false })}
        onDone={vi.fn()}
        insert={{
          mode: 'replace',
          onPick: vi.fn(),
          onBack,
          load: () => Promise.resolve(ICONS as unknown as AnyIconSet),
        }}
      />,
    );
    await settle();
    const aside = screen.getByRole('complementary', { name: 'Inspector' });
    expect(within(aside).getByRole('region', { name: 'Replace icon' })).toBeTruthy();
    expect(within(aside).getByRole('tablist', { name: 'Icon sets' })).toBeTruthy();
    expect(within(aside).queryByText('Select something to see its properties here.')).toBeNull();
    fireEvent.keyDown(within(aside).getByRole('textbox', { name: 'Search icons' }), {
      key: 'Escape',
    });
    expect(onBack).toHaveBeenCalledOnce();
  });
});
