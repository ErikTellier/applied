// The whiteboard's commands (docs/specs/ribbon-unified.md, whiteboard-shell.md, item 8): the fixed
// ones (the lists, Back and Forward, Undo and Redo, Cut, Copy and Duplicate), the tools, and the
// File, Home and View groups' actions, described once, as data, so Ctrl+K lists them and the page
// runs what a command names. Every page is a whiteboard (docs/specs/whiteboard-1-0.md), so every
// command shows on every page.
import { createElement, type ReactElement } from 'react';
import { BRICK_COLORS, COLOR_INK } from '@applied/contracts/brick';
import { STROKE_WIDTHS } from '@applied/contracts/stroke';
import type { AppUpdate } from '../../api/project.js';
import type { Tool } from '../../board/shell-store.js';
import type { LineStyle } from '../../board/rich-edits.js';
import {
  AgentsIcon,
  BoldIcon,
  BulletsIcon,
  CopyIcon,
  CutIcon,
  DiagramIcon,
  DiamondIcon,
  DuplicateIcon,
  ElbowArrowIcon,
  EllipseIcon,
  FrameIcon,
  IconsIcon,
  ImageIcon,
  ItalicIcon,
  LineIcon,
  NewProjectIcon,
  NoteIcon,
  OpenProjectIcon,
  PencilIcon,
  RemarkIcon,
  RectangleIcon,
  SaveCopyIcon,
  SelectIcon,
  SmallTableIcon,
  SwatchIcon,
  TextIcon,
  TitleIcon,
  UpdateIcon,
  WidthIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '../action-icons.js';
import {
  BackIcon,
  ForwardIcon,
  FitIcon,
  FitSelectionIcon,
  HandIcon,
  HideIcon,
  ListsIcon,
  RedoIcon,
  InspectorIcon,
  UndoIcon,
  ZoomActualIcon,
} from '../icons.js';
import { PATHS, PathIcon } from './dock-icons.js';
import { PlayIcon } from './play-icons.js';
import { TidyIcon } from './selection-icons.js';

/** The tooltip of a button whose work is not there yet. */
export const SOON = 'Coming soon';

/**
 * RibbonTab
 *
 * Usage:  a fixed tab of the ribbon, by its name as shown.
 */
export type RibbonTab = 'File' | 'Home' | 'View';

/** The fixed tabs, in their order (docs/specs/ribbon-unified.md). */
export const RIBBON_TABS: readonly RibbonTab[] = ['File', 'Home', 'View'];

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
  | 'tidy'
  | `color:${number}`
  | `style:${LineStyle}`
  | 'library'
  | 'image'
  | 'table'
  | 'newProject'
  | 'openProject'
  | 'saveCopy'
  | 'agents'
  | 'recent'
  | 'back'
  | 'forward'
  | `pen:${number}`
  | `highlighter:${number}`
  | `width:${number}`
  | 'zoomOut'
  | 'zoomIn'
  | 'zoomActual'
  | 'fitAll'
  | 'fitSelection'
  | 'toggleLists'
  | 'togglePanel'
  | 'play'
  | 'hideInterface'
  | 'shortcuts'
  | 'checkUpdates'
  | 'installUpdate';

/**
 * RibbonCommand
 *
 * Usage:  a button of the fixed bar or of a fixed tab.
 * Fields:
 *   - id:       unique in the table
 *   - tab, group: where it shows; a divider separates two groups. The fixed bar's have no tab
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

// A tool's button, in Home and in the fixed bar's tool menu
const tool = (
  group: string,
  value: Tool,
  label: string,
  icon: () => ReactElement,
): RibbonCommand => ({
  id: `tool-${value}`,
  tab: 'Home',
  group,
  label,
  icon,
  tool: value,
});

// A button of the fixed bar: no tab
const fixed = (
  group: string,
  value: RibbonAction,
  label: string,
  icon: () => ReactElement,
  extra: Partial<RibbonCommand> = {},
): RibbonCommand => ({
  id: `fixed-${value}`,
  group,
  label,
  icon,
  action: value,
  ...extra,
});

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
const HOME_COLORS: readonly { index: number; name: string }[] = [
  { index: COLOR_INK, name: 'Ink' },
  { index: 2, name: 'Blue' },
  { index: 3, name: 'Green' },
  { index: 4, name: 'Amber' },
  { index: 6, name: 'Red' },
];

/** The Pencil's pens, by their colour's index. */
const PEN_COLORS: readonly { index: number; name: string }[] = [
  { index: COLOR_INK, name: 'Black' },
  { index: 2, name: 'Blue' },
  { index: 6, name: 'Red' },
];

/** The Pencil's highlighters, by their colour's index. */
const HIGHLIGHTER_COLORS: readonly { index: number; name: string }[] = [
  { index: 4, name: 'Yellow' },
  { index: 3, name: 'Green' },
];

/** The pen's widths' names, by their index in STROKE_WIDTHS. */
const WIDTH_NAMES = ['Fine', 'Medium', 'Bold'] as const;

/**
 * FIXED
 *
 * Usage:  the fixed bar's buttons, in their order: at the ribbon's line's left on every page, tab
 * and selection, so the hand finds them at the same place (docs/specs/ribbon-unified.md, 1 to 4).
 * The page runs each on the whiteboard's history and selection.
 */
export const FIXED: readonly RibbonCommand[] = [
  fixed('Pages', 'toggleLists', 'Hide the tree (Ctrl+Shift+\\)', ListsIcon),
  fixed('Pages', 'togglePanel', 'Show or hide the inspector (Ctrl+I)', InspectorIcon),
  fixed('Pages', 'play', 'Play (Ctrl+Alt+P)', PlayIcon),
  fixed('Go', 'back', 'Back (Alt+Left)', BackIcon),
  fixed('Go', 'forward', 'Forward (Alt+Right)', ForwardIcon),
  fixed('History', 'undo', 'Undo (Ctrl+Z)', UndoIcon),
  fixed('History', 'redo', 'Redo (Ctrl+Y)', RedoIcon),
  fixed('Clipboard', 'cut', 'Cut (Ctrl+X)', CutIcon, { needs: 'selection' }),
  fixed('Clipboard', 'copy', 'Copy (Ctrl+C)', CopyIcon, { needs: 'selection' }),
  fixed('Clipboard', 'duplicate', 'Duplicate (Ctrl+D)', DuplicateIcon, { needs: 'selection' }),
  fixed('Arrange', 'tidy', 'Tidy up', TidyIcon, { needs: 'selection' }),
];

/** The tools, in their order: Home's first groups, and the tool button's menu. */
export const TOOLS: readonly RibbonCommand[] = [
  tool('Move', 'select', 'Select (V)', SelectIcon),
  tool('Move', 'hand', 'Hand (H)', HandIcon),
  tool('Shapes', 'rectangle', 'Rectangle (R)', RectangleIcon),
  tool('Shapes', 'ellipse', 'Ellipse (O)', EllipseIcon),
  tool('Shapes', 'diamond', 'Diamond (D)', DiamondIcon),
  tool('Shapes', 'note', 'Note (N)', NoteIcon),
  tool('Shapes', 'text', 'Text (T)', TextIcon),
  tool('Links', 'arrow', 'Elbow arrow (A)', ElbowArrowIcon),
  tool('Links', 'line', 'Line (L)', LineIcon),
  tool('Links', 'frame', 'Frame (F)', FrameIcon),
  tool('Draw', 'pencil', 'Pencil (P)', PencilIcon),
  tool('Draw', 'remark', 'Remark (C)', RemarkIcon),
  tool('Draw', 'eraser', 'Eraser (E)', () => createElement(PathIcon, { d: PATHS.eraser })),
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
  // What AI agents may do in the project (docs/specs/mcp.md): its panel opens and closes
  action(
    'File',
    'Agents',
    'agents',
    'Agents: let AI agents read and write this notebook',
    AgentsIcon,
    {
      text: 'Agents',
    },
  ),

  // Home's tools
  ...TOOLS,
  action('Home', 'Media', 'library', 'Icon library (I)', IconsIcon),
  action('Home', 'Media', 'image', 'Image from a file', ImageIcon),
  action('Home', 'Media', 'table', 'Table', SmallTableIcon),
  ...HOME_COLORS.map(({ index, name }) =>
    action('Home', 'Colour', `color:${String(index)}` as RibbonAction, name, swatch(index), {
      needs: 'selection',
    }),
  ),
  action('Home', 'Text', 'style:title', 'Title', TitleIcon, {
    needs: 'selection',
  }),
  action('Home', 'Text', 'style:bold', 'Bold', BoldIcon, { needs: 'selection' }),
  action('Home', 'Text', 'style:italic', 'Italic', ItalicIcon, {
    needs: 'selection',
  }),
  action('Home', 'Text', 'style:bullet', 'Bullets', BulletsIcon, {
    needs: 'selection',
  }),

  ...PEN_COLORS.map(({ index, name }) =>
    action('Home', 'Pens', `pen:${String(index)}` as RibbonAction, `${name} pen`, swatch(index)),
  ),
  ...HIGHLIGHTER_COLORS.map(({ index, name }) =>
    action(
      'Home',
      'Highlighters',
      `highlighter:${String(index)}` as RibbonAction,
      `${name} highlighter`,
      swatch(index, true),
    ),
  ),
  ...STROKE_WIDTHS.map((_, index) =>
    action(
      'Home',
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
  action('View', 'Focus', 'hideInterface', 'Hide interface (Ctrl+\\)', HideIcon, {
    text: 'Hide interface',
  }),
  action('View', 'Focus', 'shortcuts', 'Keyboard shortcuts (Ctrl+/)', () =>
    createElement(PathIcon, { d: 'M3 6h18v12H3zM7 10h.01M12 10h.01M17 10h.01M8 14h8' }),
  ),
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

// What File's About says of the update, after the version
const UPDATE_WORDS: Record<AppUpdate['state'], string> = {
  unknown: 'Check for updates',
  checking: 'Checking for updates…',
  current: 'Up to date',
  downloading: 'Downloading the update…',
  ready: 'Update ready',
  failed: 'Could not check for updates: try again',
};

/**
 * aboutCommands
 *
 * Args:    version: the desktop app's; update: where its update stands
 * Returns: File's About group (docs/specs/releases.md): the version, checking for updates when
 *          pressed, and once an update is downloaded, its button installing it
 */
export function aboutCommands(version: string, update: AppUpdate | undefined): RibbonCommand[] {
  const state = update?.state ?? 'unknown';
  const about: RibbonCommand = {
    id: 'about-version',
    tab: 'File',
    group: 'About',
    label: `Applied ${version}: ${UPDATE_WORDS[state]}`,
    text: `Version ${version}`,
    icon: UpdateIcon,
    action: 'checkUpdates',
    needs: 'desktop',
  };

  if (state !== 'ready' || update?.version === undefined) {
    return [about];
  }

  return [
    about,
    {
      id: 'about-install',
      tab: 'File',
      group: 'About',
      label: `Restart to update to ${update.version}${update.notes ? `\n\n${update.notes}` : ''}`,
      text: `Restart to update to ${update.version}`,
      icon: UpdateIcon,
      action: 'installUpdate',
      needs: 'desktop',
    },
  ];
}

/**
 * groupsOf
 *
 * Args:    commands: buttons in their order
 * Returns: them in groups, a group a run of the same group's name
 */
function groupsOf(commands: readonly RibbonCommand[]): RibbonCommand[][] {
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
 * Returns: its buttons, in groups, in their order
 */
export function commandsOf(tab: RibbonTab): RibbonCommand[][] {
  return groupsOf(RIBBON_COMMANDS.filter((command) => command.tab === tab));
}
