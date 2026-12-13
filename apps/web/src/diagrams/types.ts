// The types of page the New page menu and window offer (docs/specs/diagram-pages.md, item 2):
// the two everyday pages, then every type of diagram in its family. Only the built types can be
// picked; the others are listed as "Soon" so the user sees where the notebook is going. The
// server keeps its own list of the types it makes (notebook.rs, DIAGRAM_TYPES); a type is built
// when both have it.
import type { PageKind } from '../api/notebook.js';

/** The families the types are listed in, in their order. */
export type PageFamily = 'Pages' | 'Data' | 'Behaviour' | 'Systems' | 'Text';

/** The families, in the order the menu and the window list them. */
export const PAGE_FAMILIES: readonly PageFamily[] = [
  'Pages',
  'Data',
  'Behaviour',
  'Systems',
  'Text',
];

/**
 * PageType
 *
 * Usage:  a type of page as the New page menu and window show it.
 * Fields:
 *   - id:     the diagram type's id (`database`), or the page's kind for Whiteboard and Note
 *   - kind:   the page's kind once made
 *   - name:   its name, as listed
 *   - family: where it is listed
 *   - line:   one line saying what it is for
 *   - about:  for the window: what Home gets and what the page checks
 *   - ready:  whether it can be made yet
 */
export interface PageType {
  id: string;
  kind: PageKind;
  name: string;
  family: PageFamily;
  line: string;
  about: string;
  ready: boolean;
}

// A type of diagram not built yet
const soon = (id: string, name: string, family: PageFamily, line: string): PageType => ({
  id,
  kind: 'diagram',
  name,
  family,
  line,
  about: `${name} pages are coming: ${line.toLowerCase()}.`,
  ready: false,
});

/** Every type, in the order listed: Whiteboard and Note first. */
export const PAGE_TYPES: readonly PageType[] = [
  {
    id: 'whiteboard',
    kind: 'whiteboard',
    name: 'Whiteboard',
    family: 'Pages',
    line: 'Draw freely: shapes, arrows, ink',
    about: 'A free board: shapes, notes, texts, arrows, frames, pictures and ink, nothing checked.',
    ready: true,
  },
  {
    id: 'note',
    kind: 'note',
    name: 'Note',
    family: 'Pages',
    line: 'Write: headings, lists, tables',
    about: 'A page of text: headings, lists, tasks, tables, code, formulas and ink over the text.',
    ready: true,
  },
  {
    id: 'database',
    kind: 'diagram',
    name: 'Database',
    family: 'Data',
    line: 'Tables, columns, relations',
    about:
      'Tables of typed columns, keys, relations from row to row, table groups and enums. Home gets Table, Relation, Enum and Table group; the page marks a table without a key, a relation between two types, two tables of one name.',
    ready: true,
  },
  soon('class', 'Class', 'Data', 'Classes and their links'),
  soon('object', 'Object', 'Data', 'Instances and their values'),
  soon('flowchart', 'Flowchart', 'Behaviour', 'Steps and decisions'),
  soon('activity', 'Activity', 'Behaviour', 'Actions, forks, swimlanes'),
  soon('state', 'State', 'Behaviour', 'States and transitions'),
  soon('sequence', 'Sequence', 'Behaviour', 'Messages between participants'),
  soon('use-case', 'Use case', 'Behaviour', 'Actors and goals'),
  soon('timing', 'Timing', 'Behaviour', 'States over time'),
  soon('mind-map', 'Mind map', 'Behaviour', 'Ideas around a centre'),
  soon('component', 'Component', 'Systems', 'Parts and interfaces'),
  soon('deployment', 'Deployment', 'Systems', 'Nodes and artifacts'),
  soon('architecture', 'Architecture', 'Systems', 'Services and their calls'),
  soon('infrastructure', 'Infrastructure', 'Systems', 'Cloud resources'),
  soon('network', 'Network', 'Systems', 'Devices and links'),
  soon('c4', 'C4', 'Systems', 'Context, containers, components'),
  soon('syntax', 'Syntax (EBNF)', 'Text', 'A grammar as railroads'),
];

/**
 * pageTypeOf
 *
 * Args:    page: a page's kind and, for a diagram page, its type's id
 * Returns: its type as listed, undefined for a type of diagram this version does not know
 */
export function pageTypeOf(page: {
  kind: PageKind;
  diagram?: string | null;
}): PageType | undefined {
  const id = page.kind === 'diagram' ? page.diagram : page.kind;

  return PAGE_TYPES.find((type) => type.id === id);
}

/**
 * untitled
 *
 * Args:    type: the type of a page being made
 * Returns: its first title: "Untitled page" for a whiteboard or a note, as before, and
 *          "Untitled <type>" for a diagram ("Untitled database")
 */
export function untitled(type: PageType): string {
  return type.kind === 'diagram' ? `Untitled ${type.name.toLowerCase()}` : 'Untitled page';
}
