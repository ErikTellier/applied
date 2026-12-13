// The ribbon's commands (docs/specs/ribbon-unified.md; ribbon-tools.md before it): the fixed bar,
// always shown at the line's left whatever the page, tab or selection (the lists, Back and
// Forward, Undo and Redo, Cut, Copy and Duplicate, then the tool), and the three fixed tabs'
// groups and buttons, described once, as data. No command shows in two places, so the tabs hold
// what only they do. The ribbon draws this table and the page runs what a button names, so a tab
// is added (a future page kind's) by adding rows, not code. The selection's own tab is not here:
// it is the inspector's sections. A command says on which kinds of page it shows
// (docs/specs/notes.md, item 5): a note's Home holds its line kinds, marks and blocks, a
// whiteboard's its tools, what it inserts, and its text or, with the Pencil, the pens.
import { createElement, type ReactElement } from 'react';
import { BRICK_COLORS, COLOR_INK } from '@applied/contracts/brick';
import { STROKE_WIDTHS } from '@applied/contracts/stroke';
import type { NotebookPage } from '../../api/notebook.js';
import type { AppUpdate } from '../../api/project.js';
import type { Tool } from '../../board/shell-store.js';
import type { LineStyle } from '../../board/rich-edits.js';
import {
  AgentsIcon,
  BackIcon,
  ForwardIcon,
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
  EraserIcon,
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
  DatabaseTableIcon,
  RelationIcon,
  DatabaseViewIcon,
  EnumIcon,
  FunctionIcon,
  SequenceIcon,
  TableGroupIcon,
  AddFromModelIcon,
  ArrangeTablesIcon,
  DetailFullIcon,
  DetailHeaderIcon,
  DetailKeysIcon,
  FocusIcon,
  ViewPageIcon,
  ProblemsIcon,
} from '../icons.js';

/**
 * RibbonPage
 *
 * Usage:  what the ribbon shows its commands for: a whiteboard, a note, or a diagram page by its
 * type (docs/specs/diagram-pages.md, item 5), whose Home holds its type's tools in place of the
 * shapes.
 */
export type RibbonPage = 'whiteboard' | 'note' | 'database';

/**
 * ribbonPageOf
 *
 * Args:    page: the page shown, if any
 * Returns: what the ribbon shows its commands for: its kind, or its diagram type; a diagram of a
 *          type this version does not know is shown as a whiteboard (opened read-only)
 */
export function ribbonPageOf(page: Pick<NotebookPage, 'kind' | 'diagram'> | undefined): RibbonPage {
  if (page?.kind === 'note') {
    return 'note';
  }

  return page?.kind === 'diagram' && page.diagram === 'database' ? 'database' : 'whiteboard';
}

/** The tooltip of a button whose work is not there yet. */
export const SOON = 'Coming soon';

/**
 * RibbonTab
 *
 * Usage:  a fixed tab of the ribbon, by its name as shown.
 */
export type RibbonTab = 'File' | 'Home' | 'View';

/**
 * The fixed tabs, in their order, the same on every kind of page (docs/specs/ribbon-unified.md);
 * Home is shown at the start (docs/specs/notebook.md, decision 4).
 */
export const RIBBON_TABS: readonly RibbonTab[] = ['File', 'Home', 'View'];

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
  | 'hideInterface'
  | 'checkUpdates'
  // A Database page's (docs/specs/database-editor.md, item 18): a group around the tables
  // selected, every table arranged, the side panel's Problems tab
  | 'db:group'
  | 'db:arrange'
  | 'db:problems'
  // Its detail levels on every table and its focus (docs/specs/database-detail-levels.md)
  | 'db:detail:full'
  | 'db:detail:keys'
  | 'db:detail:header'
  | 'db:focus'
  // One model on several pages (docs/specs/database-model-pages.md, items 2 and 8)
  | 'db:addFromModel'
  | 'db:newView'
  | 'installUpdate'
  // A note's (docs/specs/notes.md): run by its editor
  | 'note:link'
  | `note:mark:${NoteMark}`
  | `note:line:${NoteLine}`
  | `note:insert:${NoteBlock}`;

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
 *               runs it, 'view' when only on a view of a database model (shown disabled otherwise)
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
  needs?: 'selection' | 'desktop' | 'view';
  pages?: readonly RibbonPage[];
}

// Shown on every kind of page
const EVERY: readonly RibbonPage[] = ['whiteboard', 'note', 'database'];
// Shown on the pages that are boards: a whiteboard and a diagram page (its annotations, its
// pictures, its zoom). A command that names no pages is one of these.
export const BOARDS: readonly RibbonPage[] = ['whiteboard', 'database'];
// Shown on a whiteboard alone: its shapes and links, and what styles them from Home (a diagram
// page has its type's tools and the selection's tab)
const WHITEBOARD: readonly RibbonPage[] = ['whiteboard'];
// Shown on a Database page alone (docs/specs/diagram-pages.md, item 17)
const DATABASE: readonly RibbonPage[] = ['database'];
// Shown on a note alone
const NOTE: readonly RibbonPage[] = ['note'];

// A tool's button, in Home and in the fixed bar's tool menu; a whiteboard's alone unless said
const tool = (
  group: string,
  value: Tool,
  label: string,
  icon: () => ReactElement,
  pages?: readonly RibbonPage[],
): RibbonCommand => ({
  id: `tool-${value}`,
  tab: 'Home',
  group,
  label,
  icon,
  tool: value,
  ...(pages ? { pages } : {}),
});

// A button of the fixed bar: no tab, every kind of page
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
  pages: EVERY,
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
export const HOME_COLORS: readonly { index: number; name: string }[] = [
  { index: COLOR_INK, name: 'Ink' },
  { index: 2, name: 'Blue' },
  { index: 3, name: 'Green' },
  { index: 4, name: 'Amber' },
  { index: 6, name: 'Red' },
];

/** The Pencil's pens, by their colour's index. */
export const PEN_COLORS: readonly { index: number; name: string }[] = [
  { index: COLOR_INK, name: 'Black' },
  { index: 2, name: 'Blue' },
  { index: 6, name: 'Red' },
];

/** The Pencil's highlighters, by their colour's index. */
export const HIGHLIGHTER_COLORS: readonly { index: number; name: string }[] = [
  { index: 4, name: 'Yellow' },
  { index: 3, name: 'Green' },
];

/** The pen's widths' names, by their index in STROKE_WIDTHS. */
export const WIDTH_NAMES = ['Fine', 'Medium', 'Bold'] as const;

/**
 * FIXED
 *
 * Usage:  the fixed bar's buttons, in their order: at the ribbon's line's left on every page, tab
 * and selection, so the hand finds them at the same place (docs/specs/ribbon-unified.md, 1 to 4).
 * The page runs each on what is shown: a whiteboard's history and selection, or a note's editor.
 * The tool's button follows them, drawn by the ribbon (its icon is the tool in use).
 */
export const FIXED: readonly RibbonCommand[] = [
  fixed('Pages', 'toggleLists', 'Lists (Ctrl+Shift+H)', ListsIcon),
  fixed('Go', 'back', 'Back (Alt+Left)', BackIcon),
  fixed('Go', 'forward', 'Forward (Alt+Right)', ForwardIcon),
  fixed('History', 'undo', 'Undo (Ctrl+Z)', UndoIcon),
  fixed('History', 'redo', 'Redo (Ctrl+Y)', RedoIcon),
  fixed('Clipboard', 'cut', 'Cut (Ctrl+X)', CutIcon, { needs: 'selection' }),
  fixed('Clipboard', 'copy', 'Copy (Ctrl+C)', CopyIcon, { needs: 'selection' }),
  fixed('Clipboard', 'duplicate', 'Duplicate (Ctrl+D)', DuplicateIcon, { needs: 'selection' }),
];

// A Database page's Group: an action on the tables selected, beside its tools in Home
// (docs/specs/database-editor.md, item 18)
const TABLE_GROUP: RibbonCommand = {
  id: 'db-group',
  tab: 'Home',
  group: 'Diagram',
  label: 'Group (G)',
  icon: TableGroupIcon,
  action: 'db:group',
  needs: 'selection',
  pages: DATABASE,
};

/**
 * The tools, in their order: Home's first groups, and the tool button's menu. On a note, Select
 * (its text) and the ink's tools alone (docs/specs/ribbon-unified.md, items 3 and 8).
 */
export const TOOLS: readonly RibbonCommand[] = [
  tool('Move', 'select', 'Select (V)', SelectIcon, EVERY),
  tool('Move', 'hand', 'Hand (H)', HandIcon),
  tool('Shapes', 'rectangle', 'Rectangle (R)', RectangleIcon, WHITEBOARD),
  tool('Shapes', 'ellipse', 'Ellipse (O)', EllipseIcon, WHITEBOARD),
  tool('Shapes', 'diamond', 'Diamond (D)', DiamondIcon, WHITEBOARD),
  tool('Diagram', 'table', 'Table (T)', DatabaseTableIcon, DATABASE),
  tool('Diagram', 'relation', 'Relation (R)', RelationIcon, DATABASE),
  tool('Diagram', 'enum', 'Enum (E)', EnumIcon, DATABASE),
  // A view (docs/specs/database-schemas-views.md, item 19): W, its V is the Select's
  tool('Diagram', 'view', 'View (W)', DatabaseViewIcon, DATABASE),
  tool('Diagram', 'sequence', 'Sequence (S)', SequenceIcon, DATABASE),
  tool('Diagram', 'routine', 'Function (U)', FunctionIcon, DATABASE),
  tool('Shapes', 'note', 'Note (N)', NoteIcon),
  tool('Shapes', 'text', 'Text (T)', TextIcon, WHITEBOARD),
  // A Database page's Text: its T is the Table's
  { ...tool('Shapes', 'text', 'Text (X)', TextIcon, DATABASE), id: 'tool-text-database' },
  tool('Links', 'arrow', 'Elbow arrow (A)', ElbowArrowIcon, WHITEBOARD),
  tool('Links', 'line', 'Line (L)', LineIcon, WHITEBOARD),
  tool('Links', 'frame', 'Frame (F)', FrameIcon, WHITEBOARD),
  tool('Draw', 'pencil', 'Pencil (P)', PencilIcon, EVERY),
  // Not on a Database page: its E is the Enum's, and Home has none (item 18)
  tool('Draw', 'eraser', 'Eraser (E)', EraserIcon, ['whiteboard', 'note']),
];

// A line kind's button of a note's Home
const noteLine = (value: NoteLine, label: string, icon: () => ReactElement): RibbonCommand => ({
  id: `note-line-${value}`,
  tab: 'Home',
  group: value.startsWith('h') || value === 'paragraph' ? 'Kinds' : 'Lists',
  label,
  icon,
  action: `note:line:${value}`,
  pages: NOTE,
});

/** A note's line kinds, Home's first groups on a note, where a whiteboard has its tools. */
export const NOTE_LINES: readonly RibbonCommand[] = [
  noteLine('paragraph', 'Text (Ctrl+Alt+0)', ParagraphIcon),
  noteLine('h1', 'Heading 1 (Ctrl+Alt+1)', Heading1Icon),
  noteLine('h2', 'Heading 2 (Ctrl+Alt+2)', Heading2Icon),
  noteLine('h3', 'Heading 3 (Ctrl+Alt+3)', Heading3Icon),
  noteLine('bullet', 'Bulleted list (- )', BulletsIcon),
  noteLine('numbered', 'Numbered list (1. )', NumberedIcon),
  noteLine('task', 'Task list ([] )', TaskIcon),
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
  // What AI agents may do in the project (docs/specs/mcp.md): its panel opens and closes
  action(
    'File',
    'Agents',
    'agents',
    'Agents: let AI agents read and write this notebook',
    AgentsIcon,
    {
      text: 'Agents',
      pages: EVERY,
    },
  ),

  // Home's tools, the Table group after the Function
  ...TOOLS.flatMap((command) => (command.tool === 'routine' ? [command, TABLE_GROUP] : [command])),
  action('Home', 'Media', 'library', 'Icon library (I)', IconsIcon),
  action('Home', 'Media', 'image', 'Image from a file', ImageIcon),
  // A Database page's arrangement of every table (docs/specs/database-editor.md, items 18, 22)
  action('Home', 'Arrange', 'db:arrange', 'Arrange every table (Shift+A)', ArrangeTablesIcon, {
    pages: DATABASE,
  }),
  // A Database page's detail levels on every table, and the focus on the tables selected
  // (docs/specs/database-detail-levels.md, items 5 and 10)
  action('Home', 'Detail', 'db:detail:full', 'Every table in full (Alt+1)', DetailFullIcon, {
    pages: DATABASE,
  }),
  action(
    'Home',
    'Detail',
    'db:detail:keys',
    'Every table: keys and relations (Alt+2)',
    DetailKeysIcon,
    { pages: DATABASE },
  ),
  action(
    'Home',
    'Detail',
    'db:detail:header',
    'Every table: names only (Alt+3)',
    DetailHeaderIcon,
    {
      pages: DATABASE,
    },
  ),
  action(
    'Home',
    'Detail',
    'db:focus',
    'Focus on neighbours (F); two tables: the path between them',
    FocusIcon,
    { pages: DATABASE },
  ),
  // A model's views (docs/specs/database-model-pages.md, items 2 and 8): its tables put on a view,
  // a view made
  action('Home', 'Model', 'db:addFromModel', 'Add from model (M)', AddFromModelIcon, {
    needs: 'view',
    pages: DATABASE,
  }),
  action('Home', 'Model', 'db:newView', 'New view', ViewPageIcon, { pages: DATABASE }),
  ...HOME_COLORS.map(({ index, name }) =>
    action('Home', 'Colour', `color:${String(index)}` as RibbonAction, name, swatch(index), {
      needs: 'selection',
      pages: WHITEBOARD,
    }),
  ),
  action('Home', 'Text', 'style:title', 'Title', TitleIcon, {
    needs: 'selection',
    pages: WHITEBOARD,
  }),
  action('Home', 'Text', 'style:bold', 'Bold', BoldIcon, { needs: 'selection', pages: WHITEBOARD }),
  action('Home', 'Text', 'style:italic', 'Italic', ItalicIcon, {
    needs: 'selection',
    pages: WHITEBOARD,
  }),
  action('Home', 'Text', 'style:bullet', 'Bullets', BulletsIcon, {
    needs: 'selection',
    pages: WHITEBOARD,
  }),

  ...PEN_COLORS.map(({ index, name }) =>
    action('Home', 'Pens', `pen:${String(index)}` as RibbonAction, `${name} pen`, swatch(index), {
      pages: EVERY,
    }),
  ),
  ...HIGHLIGHTER_COLORS.map(({ index, name }) =>
    action(
      'Home',
      'Highlighters',
      `highlighter:${String(index)}` as RibbonAction,
      `${name} highlighter`,
      swatch(index, true),
      { pages: EVERY },
    ),
  ),
  ...STROKE_WIDTHS.map((_, index) =>
    action(
      'Home',
      'Width',
      `width:${String(index)}` as RibbonAction,
      WIDTH_NAMES[index] ?? '',
      widthIcon(index),
      { pages: EVERY },
    ),
  ),
  // A Database page's problems, Home's last group, at its right: the side panel's Problems tab,
  // its count drawn on the icon (docs/specs/database-editor.md, item 18)
  action('Home', 'Problems', 'db:problems', 'Problems', ProblemsIcon, { pages: DATABASE }),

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
    pages: EVERY,
  }),

  // A note's Home (docs/specs/notes.md, item 5; ribbon-unified.md, item 8): its line kinds,
  // marks and blocks
  ...NOTE_LINES,
  action('Home', 'Marks', 'note:mark:bold', 'Bold (Ctrl+B)', BoldIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:mark:italic', 'Italic (Ctrl+I)', ItalicIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:mark:strike', 'Strikethrough', StrikeIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:mark:highlight', 'Highlight (Ctrl+Shift+H)', HighlightIcon, {
    pages: NOTE,
  }),
  action('Home', 'Marks', 'note:mark:code', 'Code (Ctrl+E)', InlineCodeIcon, { pages: NOTE }),
  action('Home', 'Marks', 'note:link', 'Link (Ctrl+K)', LinkIcon, { pages: NOTE }),

  action('Home', 'Blocks', 'note:insert:table', 'Table', TableIcon, {
    pages: NOTE,
  }),
  action('Home', 'Blocks', 'note:insert:image', 'Picture from a file', ImageIcon, {
    pages: NOTE,
  }),
  action('Home', 'Pages', 'note:insert:whiteboard', 'A whiteboard of the project', DiagramIcon, {
    pages: NOTE,
  }),
  action('Home', 'Pages', 'note:insert:pageLink', 'Link to a page ([[)', PageLinkIcon, {
    pages: NOTE,
  }),
  action('Home', 'More', 'note:insert:code', 'Code block', CodeBlockIcon, { pages: NOTE }),
  action('Home', 'More', 'note:insert:math', 'Formula ($$)', FormulaIcon, { pages: NOTE }),
  action('Home', 'More', 'note:insert:callout', 'Callout', CalloutIcon, { pages: NOTE }),
  action('Home', 'More', 'note:insert:divider', 'Divider (---)', DividerIcon, { pages: NOTE }),
  action('Home', 'More', 'note:insert:date', 'Date (@today)', DateIcon, { pages: NOTE }),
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
 * Args:    tab: a fixed tab; kind: what the page shown is (a whiteboard by default)
 * Returns: its buttons for that kind of page, in groups, in their order
 */
export function commandsOf(tab: RibbonTab, kind: RibbonPage = 'whiteboard'): RibbonCommand[][] {
  return groupsOf(
    RIBBON_COMMANDS.filter(
      (command) => command.tab === tab && (command.pages ?? BOARDS).includes(kind),
    ),
  );
}
