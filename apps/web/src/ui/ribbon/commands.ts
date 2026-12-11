// The ribbon's commands (docs/specs/notebook.md, Key functionality 7 and 8): every fixed tab, its
// groups and its buttons described once, as data. The ribbon draws this table and the page runs
// what a button names, so a tab is added (a future page kind's) by adding rows, not code. The
// selection's own tab is not here: it is the inspector's sections, drawn on the same line.
import type { ReactElement } from 'react';
import type { Tool } from '../../board/shell-store.js';
import {
  DiagramIcon,
  DiamondIcon,
  ElbowArrowIcon,
  EllipseIcon,
  FitIcon,
  FitSelectionIcon,
  FrameIcon,
  HandIcon,
  HideIcon,
  IconsIcon,
  LineIcon,
  NewProjectIcon,
  NoteIcon,
  OpenProjectIcon,
  PencilIcon,
  RectangleIcon,
  RedoIcon,
  SaveCopyIcon,
  SelectIcon,
  TextIcon,
  UndoIcon,
  ZoomActualIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../icons.js';

/** The tooltip of a button whose work is not there yet. */
export const SOON = 'Coming soon';

/**
 * RibbonTab
 *
 * Usage:  a fixed tab of the ribbon, by its name as shown.
 */
export type RibbonTab = 'File' | 'Home' | 'Insert' | 'Draw' | 'View';

/** The fixed tabs, in their order; Home is shown at the start (docs/specs/notebook.md, decision 4). */
export const RIBBON_TABS: readonly RibbonTab[] = ['File', 'Home', 'Insert', 'Draw', 'View'];

/**
 * RibbonAction
 *
 * Usage:  what a button that is not a tool runs; the page maps each to the engine.
 */
export type RibbonAction =
  | 'undo'
  | 'redo'
  | 'library'
  | 'newProject'
  | 'openProject'
  | 'saveCopy'
  | 'moveToPage'
  | 'pageCard'
  | 'zoomOut'
  | 'zoomIn'
  | 'zoomActual'
  | 'fitAll'
  | 'fitSelection'
  | 'hideInterface';

/**
 * RibbonCommand
 *
 * Usage:  a button of a fixed tab.
 * Fields:
 *   - id:       unique in the table
 *   - tab, group: where it shows; a divider separates two groups
 *   - label:    its accessible name and tooltip, with its keys ("Rectangle (R)")
 *   - text:     a word shown beside its icon, for the few that carry one
 *   - icon:     its icon
 *   - tool:     the tool it chooses, pressed while active; or
 *   - action:   what it runs
 *   - needs:    'selection' when it does nothing without one, 'desktop' when only the desktop app
 *               runs it (shown disabled otherwise)
 */
export interface RibbonCommand {
  id: string;
  tab: RibbonTab;
  group: string;
  label: string;
  text?: string;
  icon: () => ReactElement;
  tool?: Tool;
  action?: RibbonAction;
  needs?: 'selection' | 'desktop';
}

// A tool's button, its keys in its name as the tool bar had them
const tool = (
  tab: RibbonTab,
  group: string,
  value: Tool,
  label: string,
  icon: () => ReactElement,
): RibbonCommand => ({ id: `${tab}-${value}`, tab, group, label, icon, tool: value });

// An action's button
const action = (
  tab: RibbonTab,
  group: string,
  value: RibbonAction,
  label: string,
  icon: () => ReactElement,
  extra: Partial<RibbonCommand> = {},
): RibbonCommand => ({ id: `${tab}-${value}`, tab, group, label, icon, action: value, ...extra });

/** Every fixed tab's buttons, in the order they show. */
export const RIBBON_COMMANDS: readonly RibbonCommand[] = [
  action('File', 'Project', 'newProject', 'New project', NewProjectIcon, {
    text: 'New',
    needs: 'desktop',
  }),
  action('File', 'Project', 'openProject', 'Open project', OpenProjectIcon, {
    text: 'Open',
    needs: 'desktop',
  }),
  action('File', 'Project', 'saveCopy', 'Save a copy', SaveCopyIcon, {
    text: 'Save a copy',
    needs: 'desktop',
  }),

  action('Home', 'History', 'undo', 'Undo (Ctrl+Z)', UndoIcon),
  action('Home', 'History', 'redo', 'Redo (Ctrl+Y)', RedoIcon),
  tool('Home', 'Tools', 'select', 'Select (V)', SelectIcon),
  tool('Home', 'Tools', 'hand', 'Hand (H)', HandIcon),
  tool('Home', 'Tools', 'pencil', 'Pencil (P)', PencilIcon),
  tool('Home', 'Shapes', 'rectangle', 'Rectangle (R)', RectangleIcon),
  tool('Home', 'Shapes', 'ellipse', 'Ellipse (O)', EllipseIcon),
  tool('Home', 'Shapes', 'diamond', 'Diamond (D)', DiamondIcon),
  tool('Home', 'Shapes', 'note', 'Note (N)', NoteIcon),
  tool('Home', 'Shapes', 'text', 'Text (T)', TextIcon),
  tool('Home', 'Links', 'arrow', 'Elbow arrow (A)', ElbowArrowIcon),
  tool('Home', 'Links', 'line', 'Line (L)', LineIcon),
  tool('Home', 'Insert', 'frame', 'Frame (F)', FrameIcon),
  action('Home', 'Insert', 'library', 'Icon library (I)', IconsIcon),
  action('Home', 'Insert', 'pageCard', 'Page card', DiagramIcon),

  tool('Insert', 'Shapes', 'rectangle', 'Rectangle (R)', RectangleIcon),
  tool('Insert', 'Shapes', 'ellipse', 'Ellipse (O)', EllipseIcon),
  tool('Insert', 'Shapes', 'diamond', 'Diamond (D)', DiamondIcon),
  tool('Insert', 'Blocks', 'note', 'Note (N)', NoteIcon),
  tool('Insert', 'Blocks', 'text', 'Text (T)', TextIcon),
  tool('Insert', 'Blocks', 'frame', 'Frame (F)', FrameIcon),
  action('Insert', 'Blocks', 'library', 'Icon library (I)', IconsIcon, { text: 'Icons' }),
  action('Insert', 'Pages', 'pageCard', 'Page card', DiagramIcon, { text: 'Page card' }),
  action('Insert', 'Pages', 'moveToPage', 'Move to new page (Ctrl+Alt+F)', DiagramIcon, {
    text: 'Move to new page',
    needs: 'selection',
  }),

  tool('Draw', 'Tools', 'select', 'Select (V)', SelectIcon),
  tool('Draw', 'Tools', 'hand', 'Hand (H)', HandIcon),
  tool('Draw', 'Ink', 'pencil', 'Pencil (P)', PencilIcon),
  tool('Draw', 'Lines', 'line', 'Line (L)', LineIcon),
  tool('Draw', 'Lines', 'arrow', 'Elbow arrow (A)', ElbowArrowIcon),

  action('View', 'Zoom', 'zoomOut', 'Zoom out', ZoomOutIcon),
  action('View', 'Zoom', 'zoomIn', 'Zoom in', ZoomInIcon),
  action('View', 'Zoom', 'zoomActual', 'Zoom to 100% (Ctrl+0)', ZoomActualIcon, { text: '100 %' }),
  action('View', 'Fit', 'fitAll', 'Zoom to fit (Shift+1)', FitIcon, { text: 'Fit' }),
  action('View', 'Fit', 'fitSelection', 'Zoom to selection (Shift+2)', FitSelectionIcon, {
    text: 'Selection',
    needs: 'selection',
  }),
  action('View', 'Interface', 'hideInterface', 'Hide interface (Ctrl+\\)', HideIcon, {
    text: 'Hide interface',
  }),
];

/**
 * commandsOf
 *
 * Args:    tab: a fixed tab
 * Returns: its buttons in groups, in their order
 */
export function commandsOf(tab: RibbonTab): RibbonCommand[][] {
  const groups: RibbonCommand[][] = [];

  for (const command of RIBBON_COMMANDS) {
    if (command.tab !== tab) {
      continue;
    }

    const last = groups.at(-1);

    if (last?.[0]?.group === command.group) {
      last.push(command);
    } else {
      groups.push([command]);
    }
  }

  return groups;
}
