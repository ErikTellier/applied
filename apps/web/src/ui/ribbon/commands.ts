// The ribbon's commands (docs/specs/ribbon-tools.md): the tool bar, always shown at the line's
// left, and every fixed tab's groups and buttons, described once, as data. No command shows in
// two tabs and no tool in a tab, so the tabs hold what only they do. The ribbon draws this table
// and the page runs what a button names, so a tab is added (a future page kind's) by adding rows,
// not code. The selection's own tab is not here: it is the inspector's sections, drawn beside
// the tool bar.
import { createElement, type ReactElement } from 'react';
import { BRICK_COLORS, COLOR_INK } from '@applied/contracts/brick';
import { STROKE_WIDTHS } from '@applied/contracts/stroke';
import type { Tool } from '../../board/shell-store.js';
import type { LineStyle } from '../../board/rich-edits.js';
import {
  BoldIcon,
  BulletsIcon,
  CopyIcon,
  CutIcon,
  DiagramIcon,
  DiamondIcon,
  DuplicateIcon,
  ElbowArrowIcon,
  EllipseIcon,
  FitIcon,
  FitSelectionIcon,
  FrameIcon,
  HandIcon,
  HideIcon,
  IconsIcon,
  ImageIcon,
  ItalicIcon,
  LineIcon,
  ListsIcon,
  NewProjectIcon,
  NoteIcon,
  OpenProjectIcon,
  PencilIcon,
  RectangleIcon,
  RedoIcon,
  SaveCopyIcon,
  SelectIcon,
  SwatchIcon,
  TextIcon,
  TitleIcon,
  UndoIcon,
  WidthIcon,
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
 * Usage:  what a button that is not a tool runs; the page maps each to the engine. Those with a
 * value name it after a colon: a colour's index, a line style, a pen's width's index.
 */
export type RibbonAction =
  | 'undo'
  | 'redo'
  | 'cut'
  | 'copy'
  | 'duplicate'
  | `color:${number}`
  | `style:${LineStyle}`
  | 'library'
  | 'image'
  | 'newProject'
  | 'openProject'
  | 'saveCopy'
  | 'recent'
  | 'moveToPage'
  | 'pageCard'
  | `pen:${number}`
  | `highlighter:${number}`
  | `width:${number}`
  | 'zoomOut'
  | 'zoomIn'
  | 'zoomActual'
  | 'fitAll'
  | 'fitSelection'
  | 'toggleLists'
  | 'hideInterface';

/**
 * RibbonCommand
 *
 * Usage:  a button of the tool bar or of a fixed tab.
 * Fields:
 *   - id:       unique in the table
 *   - tab, group: where it shows; a divider separates two groups. The tool bar's have no tab
 *   - label:    its accessible name and tooltip, with its keys ("Rectangle (R)")
 *   - text:     a word shown beside its icon, for those whose icon alone is unclear
 *   - icon:     its icon
 *   - tool:     the tool it chooses, pressed while active; or
 *   - action:   what it runs
 *   - path:     for a recent project, its file
 *   - needs:    'selection' when it does nothing without one, 'desktop' when only the desktop app
 *               runs it (shown disabled otherwise)
 */
export interface RibbonCommand {
  id: string;
  tab?: RibbonTab;
  group: string;
  label: string;
  text?: string;
  icon: () => ReactElement;
  tool?: Tool;
  action?: RibbonAction;
  path?: string;
  needs?: 'selection' | 'desktop';
}

// A tool's button, in the tool bar
const tool = (
  group: string,
  value: Tool,
  label: string,
  icon: () => ReactElement,
): RibbonCommand => ({ id: `tool-${value}`, group, label, icon, tool: value });

// An action's button
const action = (
  tab: RibbonTab,
  group: string,
  value: RibbonAction,
  label: string,
  icon: () => ReactElement,
  extra: Partial<RibbonCommand> = {},
): RibbonCommand => ({ id: `${tab}-${value}`, tab, group, label, icon, action: value, ...extra });

// A colour as CSS, from its 0xRRGGBB
const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

// A swatch's icon: the colour's dot, a band for a highlighter
const swatch =
  (index: number, wide = false): (() => ReactElement) =>
  () =>
    createElement(SwatchIcon, { color: css(BRICK_COLORS[index] ?? 0), wide });

// A width's icon: a line as thick as it draws, scaled to the icon
const widthIcon =
  (index: number): (() => ReactElement) =>
  () =>
    createElement(WidthIcon, { width: [1.2, 2.2, 3.6][index] ?? 2 });

/** The colours Home applies to the selection, by their index in BRICK_COLORS, with their names. */
export const HOME_COLORS: readonly { index: number; name: string }[] = [
  { index: COLOR_INK, name: 'Ink' },
  { index: 2, name: 'Blue' },
  { index: 3, name: 'Green' },
  { index: 4, name: 'Amber' },
  { index: 6, name: 'Red' },
];

/** Draw's pens, by their colour's index. */
export const PEN_COLORS: readonly { index: number; name: string }[] = [
  { index: COLOR_INK, name: 'Black' },
  { index: 2, name: 'Blue' },
  { index: 6, name: 'Red' },
];

/** Draw's highlighters, by their colour's index. */
export const HIGHLIGHTER_COLORS: readonly { index: number; name: string }[] = [
  { index: 4, name: 'Yellow' },
  { index: 3, name: 'Green' },
];

/** The pen's widths' names, by their index in STROKE_WIDTHS. */
export const WIDTH_NAMES = ['Fine', 'Medium', 'Bold'] as const;

/** The tool bar's buttons, in their order: always shown at the ribbon's line's left. */
export const TOOLS: readonly RibbonCommand[] = [
  tool('Move', 'select', 'Select (V)', SelectIcon),
  tool('Move', 'hand', 'Hand (H)', HandIcon),
  tool('Move', 'pencil', 'Pencil (P)', PencilIcon),
  tool('Shapes', 'rectangle', 'Rectangle (R)', RectangleIcon),
  tool('Shapes', 'ellipse', 'Ellipse (O)', EllipseIcon),
  tool('Shapes', 'diamond', 'Diamond (D)', DiamondIcon),
  tool('Shapes', 'note', 'Note (N)', NoteIcon),
  tool('Shapes', 'text', 'Text (T)', TextIcon),
  tool('Links', 'arrow', 'Elbow arrow (A)', ElbowArrowIcon),
  tool('Links', 'line', 'Line (L)', LineIcon),
  tool('Links', 'frame', 'Frame (F)', FrameIcon),
];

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
  action('Home', 'Clipboard', 'cut', 'Cut (Ctrl+X)', CutIcon, { needs: 'selection' }),
  action('Home', 'Clipboard', 'copy', 'Copy (Ctrl+C)', CopyIcon, { needs: 'selection' }),
  action('Home', 'Clipboard', 'duplicate', 'Duplicate (Ctrl+D)', DuplicateIcon, {
    text: 'Duplicate',
    needs: 'selection',
  }),
  ...HOME_COLORS.map(({ index, name }) =>
    action('Home', 'Colour', `color:${String(index)}` as RibbonAction, name, swatch(index), {
      needs: 'selection',
    }),
  ),
  action('Home', 'Text', 'style:title', 'Title', TitleIcon, { needs: 'selection' }),
  action('Home', 'Text', 'style:bold', 'Bold', BoldIcon, { needs: 'selection' }),
  action('Home', 'Text', 'style:italic', 'Italic', ItalicIcon, { needs: 'selection' }),
  action('Home', 'Text', 'style:bullet', 'Bullets', BulletsIcon, { needs: 'selection' }),

  action('Insert', 'Media', 'library', 'Icon library (I)', IconsIcon, { text: 'Icons' }),
  action('Insert', 'Media', 'image', 'Image from a file', ImageIcon, { text: 'Image' }),
  action('Insert', 'Pages', 'pageCard', 'Page card', DiagramIcon, { text: 'Page card' }),
  action('Insert', 'Pages', 'moveToPage', 'Move to new page (Ctrl+Alt+F)', DiagramIcon, {
    text: 'Move to new page',
    needs: 'selection',
  }),

  ...PEN_COLORS.map(({ index, name }) =>
    action('Draw', 'Pens', `pen:${String(index)}` as RibbonAction, `${name} pen`, swatch(index)),
  ),
  ...HIGHLIGHTER_COLORS.map(({ index, name }) =>
    action(
      'Draw',
      'Highlighters',
      `highlighter:${String(index)}` as RibbonAction,
      `${name} highlighter`,
      swatch(index, true),
    ),
  ),
  ...STROKE_WIDTHS.map((_, index) =>
    action(
      'Draw',
      'Width',
      `width:${String(index)}` as RibbonAction,
      WIDTH_NAMES[index] ?? '',
      widthIcon(index),
    ),
  ),

  action('View', 'Zoom', 'zoomOut', 'Zoom out', ZoomOutIcon),
  action('View', 'Zoom', 'zoomActual', 'Zoom to 100% (Ctrl+0)', ZoomActualIcon, { text: '100 %' }),
  action('View', 'Zoom', 'zoomIn', 'Zoom in', ZoomInIcon),
  action('View', 'Fit', 'fitAll', 'Zoom to fit (Shift+1)', FitIcon, { text: 'Fit page' }),
  action('View', 'Fit', 'fitSelection', 'Zoom to selection (Shift+2)', FitSelectionIcon, {
    text: 'Fit selection',
    needs: 'selection',
  }),
  action('View', 'Show', 'toggleLists', 'Lists (Ctrl+Shift+H)', ListsIcon, { text: 'Lists' }),
  action('View', 'Focus', 'hideInterface', 'Hide interface (Ctrl+\\)', HideIcon, {
    text: 'Hide interface',
  }),
];

/**
 * recentCommands
 *
 * Args:    recent: the desktop app's recent projects, the last opened first
 * Returns: File's Recent group: the first three, each a button opening it
 */
export function recentCommands(recent: readonly { path: string; name: string }[]): RibbonCommand[] {
  return recent.slice(0, 3).map((project) => ({
    id: `recent-${project.path}`,
    tab: 'File',
    group: 'Recent',
    label: project.name,
    text: project.name,
    icon: DiagramIcon,
    action: 'recent',
    path: project.path,
  }));
}

/**
 * groupsOf
 *
 * Args:    commands: buttons in their order
 * Returns: them in groups, a group a run of the same group's name
 */
export function groupsOf(commands: readonly RibbonCommand[]): RibbonCommand[][] {
  const groups: RibbonCommand[][] = [];

  for (const command of commands) {
    const last = groups.at(-1);

    if (last?.[0]?.group === command.group) {
      last.push(command);
    } else {
      groups.push([command]);
    }
  }

  return groups;
}

/**
 * commandsOf
 *
 * Args:    tab: a fixed tab
 * Returns: its buttons in groups, in their order
 */
export function commandsOf(tab: RibbonTab): RibbonCommand[][] {
  return groupsOf(RIBBON_COMMANDS.filter((command) => command.tab === tab));
}
