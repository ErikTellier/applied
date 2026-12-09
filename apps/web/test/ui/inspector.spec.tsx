// @vitest-environment jsdom
// The inspector card (docs/specs/inspector.md, criterion 4): the head naming one brick, an
// untitled one or several; the common values pressed, none for a value the bricks differ in and
// the group saying so; each press calling back with its property and value; the controls to come
// disabled, "Bientôt disponible", calling nothing; the actions; one Tab stop per group, the
// arrows moving within it; Escape giving the keyboard back.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { BORDER_NONE, BORDER_THICK, BORDER_THIN } from '@applied/contracts/brick';
import { ARROW_THICK } from '@applied/contracts/arrow';
import type { InspectorState, ShownInspector } from '../../src/board/inspector-state.js';
import { Inspector } from '../../src/ui/inspector.js';
import { SOON } from '../../src/ui/tool-bar.js';

afterEach(() => {
  cleanup();
});

const ONE: InspectorState = {
  count: 1,
  name: 'API passerelle',
  fill: 2,
  border: BORDER_THIN,
  dashed: false,
  textSize: 1,
  bordered: true,
};

function shown(state: ShownInspector = ONE) {
  const calls = { onEdit: vi.fn(), onDuplicate: vi.fn(), onDelete: vi.fn(), onDone: vi.fn() };
  render(<Inspector state={state} {...calls} />);
  return calls;
}

const pressed = (group: HTMLElement): string[] =>
  within(group)
    .queryAllByRole('button', { pressed: true })
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);

describe('Inspector', () => {
  it('names one brick, an untitled one, or several', () => {
    shown();
    expect(screen.getByRole('complementary', { name: 'Inspecteur' })).toBeTruthy();
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('API passerelle');
    expect(screen.getByText('Rectangle')).toBeTruthy();
    cleanup();

    shown({ ...ONE, name: '' });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Sans texte');
    cleanup();

    shown({ ...ONE, count: 3, name: undefined });
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('3 briques');
  });

  it('presses the common values', () => {
    shown();

    expect(pressed(screen.getByRole('group', { name: 'Remplissage' }))).toEqual([
      'Remplissage bleu',
    ]);
    expect(pressed(screen.getByRole('group', { name: 'Couleur de bordure' }))).toEqual([
      'Bordure ardoise',
    ]);
    expect(pressed(screen.getByRole('group', { name: 'Épaisseur de bordure' }))).toEqual(['Fine']);
    expect(pressed(screen.getByRole('group', { name: 'Style de bordure' }))).toEqual(['Continue']);
    expect(pressed(screen.getByRole('group', { name: 'Taille du texte' }))).toEqual(['M']);
    expect(pressed(screen.getByRole('group', { name: 'Alignement du texte' }))).toEqual(['Centre']);
  });

  it('presses none where the bricks differ, the group saying so', () => {
    shown({ ...ONE, count: 2, name: undefined, fill: 'mixed', border: 'mixed', textSize: 'mixed' });

    expect(pressed(screen.getByRole('group', { name: 'Remplissage (plusieurs)' }))).toEqual([]);
    expect(
      pressed(screen.getByRole('group', { name: 'Épaisseur de bordure (plusieurs)' })),
    ).toEqual([]);
    expect(pressed(screen.getByRole('group', { name: 'Couleur de bordure' }))).toEqual([]);
    expect(pressed(screen.getByRole('group', { name: 'Taille du texte (plusieurs)' }))).toEqual([]);
  });

  it('calls back each press with its property and value', () => {
    const calls = shown();

    fireEvent.click(screen.getByRole('button', { name: 'Remplissage violet' }));
    fireEvent.click(screen.getByRole('button', { name: 'Aucune' }));
    fireEvent.click(screen.getByRole('button', { name: 'Épaisse' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tirets' }));
    fireEvent.click(screen.getByRole('button', { name: 'XL' }));

    expect(calls.onEdit.mock.calls).toEqual([
      ['fill', 7],
      ['border', BORDER_NONE],
      ['border', BORDER_THICK],
      ['dashed', true],
      ['textSize', 3],
    ]);
  });

  it('shows the controls to come disabled, calling nothing', () => {
    const calls = shown();
    const soon = [
      "Plus d'actions",
      'Bordure bleu',
      'Bordure violet',
      'Moyenne',
      'Points',
      'Gauche',
      'Droite',
      'Ordre',
    ];

    for (const name of soon) {
      const button = screen.getByRole('button', { name });
      expect(button.getAttribute('aria-disabled')).toBe('true');
      expect(button.title).toBe(SOON);
      fireEvent.click(button);
    }

    expect(calls.onEdit).not.toHaveBeenCalled();
  });

  it('duplicates and deletes', () => {
    const calls = shown();

    fireEvent.click(screen.getByRole('button', { name: 'Dupliquer (Ctrl+D)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer (Suppr)' }));

    expect(calls.onDuplicate).toHaveBeenCalledOnce();
    expect(calls.onDelete).toHaveBeenCalledOnce();
  });

  it('is one Tab stop per group, the arrows moving within it, Escape giving it back', () => {
    const calls = shown();
    const fills = within(screen.getByRole('group', { name: 'Remplissage' })).getAllByRole('button');

    const fill = (i: number): HTMLElement => fills[i] ?? document.body;

    // The pressed swatch is the stop
    expect(fills.map((button) => button.tabIndex)).toEqual([-1, -1, 0, -1, -1, -1, -1, -1]);

    fills[2]?.focus();
    fireEvent.keyDown(fill(2), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(fills[3]);
    fireEvent.keyDown(fill(3), { key: 'End' });
    expect(document.activeElement).toBe(fills[7]);
    fireEvent.keyDown(fill(7), { key: 'ArrowRight' });
    expect(document.activeElement).toBe(fills[0]);

    fireEvent.keyDown(fill(0), { key: 'Escape' });
    expect(calls.onDone).toHaveBeenCalledOnce();
  });

  it('shows an arrow selected alone: its stroke and its ends, each press calling back', () => {
    const calls = shown({
      kind: 'arrows',
      count: 1,
      lines: false,
      width: ARROW_THICK,
      dashed: 'mixed',
      start: false,
      end: true,
      shaped: false,
    });

    expect(screen.getByRole('heading', { name: 'Flèche' })).toBeTruthy();
    // No route shaped by hand: nothing to give back to the router
    expect(screen.queryByRole('button', { name: 'Tracé automatique' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Remplissage' })).toBeNull();
    expect(pressed(screen.getByRole('group', { name: 'Épaisseur du trait' }))).toEqual(['Épais']);
    expect(pressed(screen.getByRole('group', { name: 'Style du trait (plusieurs)' }))).toEqual([]);
    expect(pressed(screen.getByRole('group', { name: 'Fin' }))).toEqual(['Flèche']);

    fireEvent.click(within(screen.getByRole('group', { name: 'Début' })).getByText('Flèche'));
    expect(calls.onEdit).toHaveBeenCalledWith('startHead', true);
    fireEvent.click(screen.getByRole('button', { name: 'Supprimer (Suppr)' }));
    expect(calls.onDelete).toHaveBeenCalled();
  });

  it('offers the router route back for an arrow shaped by hand', () => {
    const calls = shown({
      kind: 'arrows',
      count: 1,
      lines: false,
      width: ARROW_THICK,
      dashed: false,
      start: false,
      end: true,
      shaped: true,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Tracé automatique' }));
    expect(calls.onEdit).toHaveBeenCalledWith('autoRoute', true);
  });
});
