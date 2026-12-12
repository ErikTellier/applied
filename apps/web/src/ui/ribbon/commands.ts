// The ribbon's commands (docs/specs/ribbon-tools.md): the tool bar, always shown at the line's
// left, and every fixed tab's groups and buttons, described once, as data. No command shows in
// two tabs and no tool in a tab, so the tabs hold what only they do. The ribbon draws this table
// and the page runs what a button names, so a tab is added (a future page kind's) by adding rows,
// not code. The selection's own tab is not here: it is the inspector's sections, drawn beside
// the tool bar. A command says on which kinds of page it shows (docs/specs/notes.md, item 5): a
// note has its own tool bar (the lines' kinds) and its own Home and Insert, and no Draw.
import { createElement, type ReactElement } from 'react';
import { BRICK_COLORS, COLOR_INK } from '@applied/contracts/brick';
import { STROKE_WIDTHS } from '@applied/contracts/stroke';
import type { PageKind } from '../../api/notebook.js';
import type { AppUpdate } from '../../api/project.js';
import type { Tool } from '../../board/shell-store.js';
import type { LineStyle } from '../../board/rich-edits.js';
import {
  BoldIcon,
  BulletsIcon,
  CalloutIcon,
  CodeBlockIcon,
  CopyIcon,
  DateIcon,
  DividerIcon,
  FormulaIcon,
  Heading1Icon,
  Heading2Icon,
  Heading3Icon,
  HighlightIcon,
  InlineCodeIcon,
  LinkIcon,
  NumberedIcon,
  PageLinkIcon,
  ParagraphIcon,
  StrikeIcon,
  TableIcon,
  TaskIcon,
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
  UpdateIcon,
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
 * tabsOf
 *
 * Args:    kind: the kind of the page shown
 * Returns: the fixed tabs it shows: a note has no Draw (docs/specs/notes.md, item 5)
 */
export function tabsOf(kind: PageKind): readonly RibbonTab[] {
  return kind === 'note' ? RIBBON_TABS.filter((tab) => tab !== 'Draw') : RIBBON_TABS;
}

/** What a note's mark, line kind and inserted block are named, as the editor takes them. */
export type NoteMark = 'bold' | 'italic' | 'strike' | 'highlight' | 'code';
export type NoteLine = 'paragraph' | 'h1' | 'h2' | 'h3' | 'bullet' | 'numbered' | 'task';
export type NoteBlock =
  'table' | 'code' | 'math' | 'callout' | 'divider' | 'date' | 'image' | 'whiteboard' | 'pageLink';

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
  | 'hideInterface'
  | 'checkUpdates'
  | 'installUpdate'
  // A note's (docs/specs/notes.md): run by its editor
  | 'note:undo'
  | 'note:redo'
  | 'note:cut'
  | 'note:copy'
  | 'note:link'
  | `note:mark:${NoteMark}`
  | `note:line:${NoteLine}`
  | `note:insert:${NoteBlock}`;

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
 *   - pages:    the kinds of page it shows on; a whiteboard alone when left out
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
  pages?: readonly PageKind[];
}

// Shown on every kind of page
const EVERY: readonly PageKind[] = ['whiteboard', 'note'];
// Shown on a note alone
const NOTE: readonly PageKind[] = ['note'];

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
    pages: EVERY,
  }),
  action('File', 'Project', 'openProject', 'Open project', OpenProjectIcon, {
    text: 'Open',
    needs: 'desktop',
    pages: EVERY,
  }),
  action('File', 'Project', 'saveCopy', 'Save a copy', SaveCopyIcon, {
    text: 'Save a copy',
    needs: 'desktop',
    pages: EVERY,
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
  action('View', 'Show', 'toggleLists', 'Lists (Ctrl+Shift+H)', ListsIcon, {
    text: 'Lists',
    pages: EVERY,
  }),
  action('View', 'Focus', 'hideInterface', 'Hide interface (Ctrl+\\)', HideIcon, {
    text: 'Hide interface',
    pages: EVERY,
  }),

  // A note's Home and Insert (docs/specs/notes.md, item 5)
  action('Home', 'History', 'note:undo', 'Undo (Ctrl+Z)', UndoIcon, { pages: NOTE }),
  action('Home', 'History', 'note:redo', 'Redo (Ctrl+Y)', RedoIcon, { pages: NOTE }),
  action('Home', 'Clipboard', 'note:cut', 'Cut (Ctrl+X)', CutIcon, { pages: NOTE }),
  action('Home', 'Clipboard', 'note:copy', 'Copy (Ctrl+C)', CopyIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:mark:bold', 'Bold (Ctrl+B)', BoldIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:mark:italic', 'Italic (Ctrl+I)', ItalicIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:mark:strike', 'Strikethrough', StrikeIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:mark:highlight', 'Highlight (Ctrl+Shift+H)', HighlightIcon, {
    pages: NOTE,
  }),
  action('Home', 'Marks', 'note:mark:code', 'Code (Ctrl+E)', InlineCodeIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:link', 'Link (Ctrl+K)', LinkIcon, { pages: NOTE }),

  action('Insert', 'Blocks', 'note:insert:table', 'Table', TableIcon, {
    text: 'Table',
    pages: NOTE,
  }),
  action('Insert', 'Blocks', 'note:insert:image', 'Picture from a file', ImageIcon, {
    text: 'Picture',
    pages: NOTE,
  }),
  action('Insert', 'Pages', 'note:insert:whiteboard', 'A whiteboard of the project', DiagramIcon, {
    text: 'Whiteboard',
    pages: NOTE,
  }),
  action('Insert', 'Pages', 'note:insert:pageLink', 'Link to a page ([[)', PageLinkIcon, {
    text: 'Page link',
    pages: NOTE,
  }),
  action('Insert', 'More', 'note:insert:code', 'Code block', CodeBlockIcon, { pages: NOTE }),
  action('Insert', 'More', 'note:insert:math', 'Formula ($$)', FormulaIcon, { pages: NOTE }),
  action('Insert', 'More', 'note:insert:callout', 'Callout', CalloutIcon, { pages: NOTE }),
  action('Insert', 'More', 'note:insert:divider', 'Divider (---)', DividerIcon, { pages: NOTE }),
  action('Insert', 'More', 'note:insert:date', 'Date (@today)', DateIcon, { pages: NOTE }),
];

// A line kind's button of a note's tool bar
const noteLine = (value: NoteLine, label: string, icon: () => ReactElement): RibbonCommand => ({
  id: `note-line-${value}`,
  group: value.startsWith('h') || value === 'paragraph' ? 'Kinds' : 'Lists',
  label,
  icon,
  action: `note:line:${value}`,
  pages: NOTE,
});

/** A note's tool bar, in place of the whiteboard's tools: the kinds of its lines. */
export const NOTE_TOOLS: readonly RibbonCommand[] = [
  noteLine('paragraph', 'Text (Ctrl+Alt+0)', ParagraphIcon),
  noteLine('h1', 'Heading 1 (Ctrl+Alt+1)', Heading1Icon),
  noteLine('h2', 'Heading 2 (Ctrl+Alt+2)', Heading2Icon),
  noteLine('h3', 'Heading 3 (Ctrl+Alt+3)', Heading3Icon),
  noteLine('bullet', 'Bulleted list (- )', BulletsIcon),
  noteLine('numbered', 'Numbered list (1. )', NumberedIcon),
  noteLine('task', 'Task list ([] )', TaskIcon),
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
    pages: EVERY,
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
      pages: EVERY,
    },
  ];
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
 * Args:    tab: a fixed tab; kind: the kind of the page shown (a whiteboard by default)
 * Returns: its buttons for that kind of page, in groups, in their order
 */
export function commandsOf(tab: RibbonTab, kind: PageKind = 'whiteboard'): RibbonCommand[][] {
  return groupsOf(
    RIBBON_COMMANDS.filter(
      (command) => command.tab === tab && (command.pages ?? ['whiteboard']).includes(kind),
    ),
  );
}
