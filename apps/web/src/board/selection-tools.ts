// What the whiteboard shell's selection bar and context menu need of the engine
// (docs/specs/whiteboard-shell.md, Key functionality 5 and 6), kept apart from board-engine.ts so
// it stays one call away: the selection's box on the screen, followed once per change of the
// selection, of its bricks or of the view; align and distribute, each one step of the history;
// Select all; and the right-click on the board, which selects the object under the pointer and
// tells the shell where to open its menu. The browser's own menu never shows on the board.
import type { BrickFields } from '@applied/contracts/change';
import {
  alignShifts,
  alignUnitsOf,
  distributeShifts,
  type AlignEdge,
  type AlignMember,
  type DistributeAxis,
  type Shift,
  type AlignUnit,
} from './align.js';
import { isArrowKey, type ArrowRoute } from './arrows.js';
import type { EditChange } from './board-editor.js';
import type { Point, View, Viewport } from './camera.js';
import { levelRect } from './insides.js';
import type { Rect } from './rect.js';
import { turnedBox } from './rotation.js';
import { SelectionBoxStore, selectionBounds } from './selection-box.js';
import type { PointerInput, Selection } from './selection.js';
import type { ShellStore } from './shell-store.js';

/**
 * SelectionToolsHost
 *
 * Usage:  what the selection's tools read of the engine: the selection, the bricks' and arrows'
 *         fields and groups, the history the moves go through as one step, the shell, the view,
 *         the level shown, a pointer's place as the tools read it, and the canvas.
 */
export interface SelectionToolsHost {
  selection: Selection;
  fieldsOf: (key: string) => BrickFields | undefined;
  arrowRoute: (key: string) => ArrowRoute | undefined;
  groupsOf: (key: string) => readonly number[];
  apply: (changes: EditChange[]) => void;
  shell: ShellStore;
  view: () => View;
  viewport: () => Viewport;
  level: () => number;
  input: (point: Point) => PointerInput;
  canvas: HTMLCanvasElement;
}

/**
 * SelectionTools
 *
 * Usage:  what selectionTools gives the engine.
 *   - box: the selection's box on the screen, for the bar
 *   - refresh: the box found again (the selection, its bricks or the tool changed), and whether
 *     a text is being written told to the shell
 *   - place: the box carried to the screen (the view changed)
 *   - align, distribute: the objects selected lined up or spaced, one step
 *   - selectAll: every object of the level shown selected
 *   - openMenu, closeMenu: the context menu opened at a point of the window, or closed
 *   - detach: the right-click's listener removed
 */
export interface SelectionTools {
  box: SelectionBoxStore;
  refresh: () => void;
  place: () => void;
  align: (edge: AlignEdge) => void;
  distribute: (axis: DistributeAxis) => void;
  selectAll: () => void;
  openMenu: (x: number, y: number, on?: 'selection' | 'board') => void;
  closeMenu: () => void;
  detach: () => void;
}

/**
 * selectionTools
 *
 * Args:    host: what the tools read of the engine
 * Returns: the tools, the right-click on the canvas listened to
 */
export function selectionTools(host: SelectionToolsHost): SelectionTools {
  const { selection, shell } = host;
  const box = new SelectionBoxStore();
  const source = {
    brickBox: (key: string): Rect | undefined => {
      const fields = host.fieldsOf(key);
      return fields ? turnedBox(fields) : undefined;
    },
    arrowRoute: (key: string) => (isArrowKey(key) ? host.arrowRoute(key) : undefined),
  };

  const refresh = (): void => {
    // No bar while the Selection tool is not the one in use, nor during a drag, a resize or a
    // marquee: it comes back once the gesture ends
    const shown = shell.get().tool === 'select' && !selection.busy && selection.selected.size > 0;
    box.setBoard(
      shown ? selectionBounds(selection.selected, source) : undefined,
      host.view(),
      host.viewport(),
    );
    shell.set({ textEditing: selection.editing !== undefined });
  };

  const place = (): void => {
    box.place(host.view(), host.viewport());
  };

  // The objects selected, as align and distribute take them; none while a gesture is under way
  const units = (): AlignUnit[] => {
    if (shell.get().tool !== 'select' || selection.busy) {
      return [];
    }

    const members: AlignMember[] = [];

    for (const key of selection.selected) {
      const fields = isArrowKey(key) ? undefined : host.fieldsOf(key);
      const arrow = fields ? undefined : host.arrowRoute(key);

      if (!fields && !arrow) {
        continue;
      }

      members.push({
        key,
        groups: host.groupsOf(key),
        box: fields ? turnedBox(fields) : undefined,
        locked: fields ? fields.locked : arrow?.fields.locked === true,
      });
    }

    return alignUnitsOf(members, selection.scope);
  };

  // The units moved by their shifts, one step of the history
  const shift = (taken: AlignUnit[], shifts: Shift[]): void => {
    const changes = selection.shiftChanges(
      taken.map((unit, i) => ({ keys: unit.keys, dx: shifts[i]?.dx ?? 0, dy: shifts[i]?.dy ?? 0 })),
    );

    if (changes.length === 0) {
      return;
    }

    // The open text closed first: its step ends, the move makes its own
    selection.close();

    try {
      host.apply(changes);
    } catch {
      // A brick no longer on the page, or a move past the board's extent: nothing moved
    }
  };

  const openMenu = (x: number, y: number, on?: 'selection' | 'board'): void => {
    shell.set({
      contextMenu: { x, y, on: on ?? (selection.selected.size > 0 ? 'selection' : 'board') },
    });
  };

  // A right-click on the board: the object under it selected (unless it is), the menu opened at
  // the pointer; on the empty board the selection is left as it is and the board's menu opens
  const onContextMenu = (event: MouseEvent): void => {
    event.preventDefault();

    if (shell.get().tool !== 'select') {
      return;
    }

    const rect = host.canvas.getBoundingClientRect();
    const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    const on = selection.pickAt(host.input(point)) ? 'selection' : 'board';
    openMenu(event.clientX, event.clientY, on);
  };

  host.canvas.addEventListener('contextmenu', onContextMenu);

  return {
    box,
    refresh,
    place,
    align: (edge) => {
      const taken = units();
      shift(taken, alignShifts(taken, edge));
    },
    distribute: (axis) => {
      const taken = units();
      shift(taken, distributeShifts(taken, axis));
    },
    selectAll: () => {
      if (shell.get().tool === 'select' && !selection.busy) {
        selection.selectWithin(levelRect(host.level()));
      }
    },
    openMenu,
    closeMenu: () => {
      shell.set({ contextMenu: undefined });
    },
    detach: () => {
      host.canvas.removeEventListener('contextmenu', onContextMenu);
    },
  };
}
