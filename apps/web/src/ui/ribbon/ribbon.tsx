// The ribbon (docs/specs/notebook.md, Key functionality 6 and 7; docs/specs/ribbon-tools.md;
// docs/specs/selection-tab.md, revision 2): text tabs, the fixed ones then the selection's in
// violet, drawn in the title bar's row when it keeps a slot for them, over a line of two white
// rounded bars. The tool bar, at the left, is the same on every tab and never wraps; the command bar
// beside it holds the active tab's items, and those that do not fit the window's width wrap out
// of sight, "…" showing them, the bar growing under the line. The chevron at the far right hides
// the line, the tabs staying, as Ctrl+F1 does.
import { createPortal } from 'react-dom';
import {
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { PageKind } from '../../api/notebook.js';
import type { AppUpdate } from '../../api/project.js';
import type { Tool } from '../../board/shell-store.js';
import { ChevronIcon, MoreIcon } from '../icons.js';
import { TextColourMenu } from '../inspector.js';
import { PinnedSlot } from './pinned.js';
import {
  aboutCommands,
  commandsOf,
  groupsOf,
  NOTE_TOOLS,
  recentCommands,
  RIBBON_TABS,
  TOOLS,
  type RibbonAction,
  type RibbonCommand,
  type RibbonTab,
} from './commands.js';

// A press that leaves the keyboard where it was
const keepFocus = (event: MouseEvent): void => {
  event.preventDefault();
};

// The line's height (styles.css's .ribbon-items)
const ROW_HEIGHT = 44;

// The line's items, the units that wrap out of sight: its elements, through those laid out as
// their children (display: contents, as the inspector's own)
function itemsOf(element: Element, into: HTMLElement[] = []): HTMLElement[] {
  for (const child of element.children) {
    if (!(child instanceof HTMLElement)) {
      continue;
    }

    const style = getComputedStyle(child);

    // A panel opened under a button floats over the page: not an item of the line
    if (style.position === 'fixed') {
      continue;
    }

    if (style.display === 'contents') {
      itemsOf(child, into);
    } else {
      into.push(child);
    }
  }

  return into;
}

/**
 * Ribbon
 *
 * Args:
 *   - active:     the tab shown: a fixed one, or 'context' for the selection's
 *   - contextual: the selection's tab's name, none without a selection
 *   - onTab:      a tab pressed
 *   - collapsed:  whether the line is hidden; onCollapse: the chevron pressed
 *   - tools:      the tool bar, at the line's left
 *   - tabsHost:   where to draw the tabs and the chevron (the title bar's slot), none while it
 *                 is not there yet; left out, they are drawn over the line
 *   - tabs:       the fixed tabs shown (those of the page's kind, docs/specs/notes.md)
 *   - children:   the active tab's items
 *
 * Returns: the tabs and the line
 */
export function Ribbon({
  active,
  contextual,
  onTab,
  collapsed,
  onCollapse,
  tools,
  tabsHost,
  tabs: fixed = RIBBON_TABS,
  children,
}: {
  active: RibbonTab | 'context';
  contextual: string | undefined;
  onTab: (tab: RibbonTab | 'context') => void;
  collapsed: boolean;
  onCollapse: () => void;
  tools?: ReactNode;
  tabsHost?: HTMLElement | null;
  tabs?: readonly RibbonTab[];
  children: ReactNode;
}): ReactElement {
  const line = useRef<HTMLDivElement>(null);
  const [wrapped, setWrapped] = useState(false);
  // The slot before the items, never wrapped: the selection's Arrange (docs/specs/selection-tab.md)
  const [pinned, setPinned] = useState<HTMLDivElement | null>(null);
  const [expanded, setExpanded] = useState(false);

  // Once a line is shown: the items past the line's first row are marked out of sight, and "…" offered when there
  // are some; measured again when the line or an item changes size, or items come and go. Not
  // after every render: the inspector renders at every frame while a value is pressed, and a
  // measure forces the page's layout
  useLayoutEffect(() => {
    const element = line.current;

    if (!element) {
      return undefined;
    }

    const observed = new WeakSet<Element>();
    const measure = (): void => {
      const row = element.firstElementChild;
      const items = row ? itemsOf(row) : [];
      // The first row's top; an item is past it when it starts below its middle (the items are of
      // several heights, centred on the row)
      const top = row?.getBoundingClientRect().top ?? 0;
      let any = false;

      for (const item of items) {
        // A new item watched for its size (a style, a font, a value changing a width)
        if (!observed.has(item)) {
          observed.add(item);
          resized.observe(item);
        }

        const out = item.getBoundingClientRect().top - top >= ROW_HEIGHT / 2;
        item.toggleAttribute('data-wrapped', out);
        any ||= out;
      }

      setWrapped(any);
    };
    const resized = new ResizeObserver(measure);
    // Items added or removed (another tab, a section shown or hidden) move the others
    const changed = new MutationObserver(measure);
    resized.observe(element);
    changed.observe(element, { childList: true, subtree: true });
    measure();

    return () => {
      resized.disconnect();
      changed.disconnect();
    };
  }, [collapsed]);

  // Another tab closes what "…" showed (set while rendering, React's way of following a value)
  const shownTab = `${active}:${contextual ?? ''}`;
  const [expandedTab, setExpandedTab] = useState(shownTab);

  if (expandedTab !== shownTab) {
    setExpandedTab(shownTab);
    setExpanded(false);
  }

  const tabs: { key: RibbonTab | 'context'; name: string }[] = [
    ...fixed.map((tab) => ({ key: tab, name: tab })),
    ...(contextual === undefined ? [] : [{ key: 'context' as const, name: contextual }]),
  ];

  const head = (
    <>
      <div className="ribbon-tabs" role="tablist" aria-label="Ribbon">
        {tabs.map(({ key, name }) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active === key}
            className={key === 'context' ? 'ribbon-tab ribbon-tab-context' : 'ribbon-tab'}
            // A tab pressed leaves the keyboard where it was: the board, or a text being written
            onMouseDown={keepFocus}
            onClick={() => {
              onTab(key);
            }}
          >
            {name}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="ribbon-collapse"
        onMouseDown={keepFocus}
        aria-label={collapsed ? 'Show the ribbon (Ctrl+F1)' : 'Hide the ribbon (Ctrl+F1)'}
        title={collapsed ? 'Show the ribbon (Ctrl+F1)' : 'Hide the ribbon (Ctrl+F1)'}
        onClick={onCollapse}
      >
        <ChevronIcon up={!collapsed} />
      </button>
    </>
  );

  return (
    <div className={collapsed ? 'ribbon ribbon-collapsed' : 'ribbon'}>
      {tabsHost === undefined ? head : tabsHost && createPortal(head, tabsHost)}
      {!collapsed && (
        <div className="ribbon-row">
          {tools}
          <div
            ref={line}
            role="tabpanel"
            aria-label={active === 'context' ? contextual : active}
            className={expanded ? 'ribbon-line ribbon-line-expanded' : 'ribbon-line'}
          >
            {/* Arrange, first: at the same place for every kind, never wrapped (selection-tab.md,
                revision 3, item 3) */}
            <div ref={setPinned} className="ribbon-pinned" />
            <div className="ribbon-items">
              <PinnedSlot.Provider value={pinned}>{children}</PinnedSlot.Provider>
            </div>
            {wrapped && (
              <button
                type="button"
                className="ribbon-button ribbon-more"
                aria-label="More commands"
                title="More commands"
                aria-expanded={expanded}
                onClick={() => {
                  setExpanded(!expanded);
                }}
              >
                <MoreIcon />
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * PenState
 *
 * Usage:  what Draw's buttons show pressed: whether the Pen tool is on, and its next line's
 * colour's index, width's index and kind (docs/specs/pencil.md).
 */
export interface PenState {
  on: boolean;
  color: number;
  width: number;
  highlighter: boolean;
}

/**
 * ToolBar
 *
 * Args:    tool: the active tool, its button pressed; onTool: a tool's button pressed
 * Returns: the tool bar: the tools in their three groups, the same on every tab
 */
export function ToolBar({
  tool,
  onTool,
}: {
  tool: Tool;
  onTool: (tool: Tool) => void;
}): ReactElement {
  return (
    <div className="ribbon-tools" role="toolbar" aria-label="Tools">
      {groupsOf(TOOLS).map((group, index) => (
        <div key={group[0]?.group} className="ribbon-group">
          {index > 0 && <div aria-hidden="true" className="ribbon-divider" />}
          {group.map((command) => (
            <CommandButton
              key={command.id}
              command={command}
              pressed={command.tool === tool}
              disabled={false}
              onPress={() => {
                if (command.tool !== undefined) {
                  onTool(command.tool);
                }
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * NoteToolBar
 *
 * Args:    onAction: a button pressed, its action (a line's kind)
 * Returns: a note's tool bar (docs/specs/notes.md, item 5), in place of the whiteboard's tools:
 *          the kinds its lines take
 */
export function NoteToolBar({
  onAction,
}: {
  onAction: (action: RibbonAction) => void;
}): ReactElement {
  return (
    <div className="ribbon-tools" role="toolbar" aria-label="Text tools">
      {groupsOf(NOTE_TOOLS).map((group, index) => (
        <div key={group[0]?.group} className="ribbon-group">
          {index > 0 && <div aria-hidden="true" className="ribbon-divider" />}
          {group.map((command) => (
            <CommandButton
              key={command.id}
              command={command}
              pressed={undefined}
              disabled={false}
              onPress={() => {
                if (command.action !== undefined) {
                  onAction(command.action);
                }
              }}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * CommandItems
 *
 * Args:
 *   - tab:          the fixed tab whose buttons to draw
 *   - library:      whether the icon library is open, its button pressed
 *   - hasSelection: whether something is selected (the buttons that need one disabled otherwise)
 *   - desktop:      whether the desktop app is there (the project's buttons disabled otherwise)
 *   - recent:       the desktop app's recent projects, File's Recent group (the open one marked)
 *   - about:        the desktop app's version and update, File's About group
 *   - pen:          the pen's state, Draw's buttons pressed by it
 *   - listsShown:   whether the notebook's lists show, View's Lists pressed then
 *   - kind:         the kind of the page shown: its buttons alone (docs/specs/notes.md)
 *   - onAction:     a button pressed: its action, and the button (a recent project's file)
 *
 * Returns: the tab's buttons, a divider between two groups
 */
export function CommandItems({
  tab,
  library,
  hasSelection,
  desktop = false,
  recent = [],
  about,
  pen,
  listsShown = true,
  kind = 'whiteboard',
  onAction,
}: {
  tab: RibbonTab;
  library: boolean;
  hasSelection: boolean;
  desktop?: boolean;
  recent?: readonly { path: string; name: string; open?: boolean }[];
  about?: { version: string; update?: AppUpdate | undefined } | undefined;
  pen?: PenState;
  listsShown?: boolean;
  kind?: PageKind;
  onAction: (action: RibbonAction, command: RibbonCommand) => void;
}): ReactElement {
  const groups = commandsOf(tab, kind);

  if (tab === 'File' && desktop && recent.length > 0) {
    groups.push(recentCommands(recent));
  }

  if (tab === 'File' && desktop && about) {
    groups.push(aboutCommands(about.version, about.update));
  }

  const openPath = recent.find((project) => project.open === true)?.path;
  // Home's text colour shows the colour picked last (selection-tab.md, revision 3, item 4)
  const [lastColour, setLastColour] = useState<number | undefined>(undefined);

  return (
    <>
      {groups.map((group, index) => (
        <div key={group[0]?.group} className="ribbon-group" aria-label={group[0]?.group}>
          {index > 0 && <div aria-hidden="true" className="ribbon-divider" />}
          {/* Home's colours: the same "A" drop-down as the selection's tab */}
          {group[0]?.group === 'Colour' && group[0].tab === 'Home' && (
            <TextColourMenu
              value={lastColour}
              disabled={!hasSelection}
              onPick={(color) => {
                const template = group[0];

                setLastColour(color);
                if (template) {
                  onAction(`color:${String(color)}` as RibbonAction, template);
                }
              }}
            />
          )}
          {(group[0]?.group === 'Colour' && group[0].tab === 'Home' ? [] : group).map((command) => {
            const open = command.path !== undefined && command.path === openPath;

            return (
              <CommandButton
                key={command.id}
                command={command}
                pressed={pressedOf(command, { library, pen, listsShown, open })}
                disabled={
                  open ||
                  (command.needs === 'selection' && !hasSelection) ||
                  (command.needs === 'desktop' && !desktop)
                }
                onPress={() => {
                  if (command.action !== undefined) {
                    onAction(command.action, command);
                  }
                }}
              />
            );
          })}
        </div>
      ))}
    </>
  );
}

// Whether a fixed tab's button shows pressed: the library open, the pen's colour, kind and width,
// the lists shown, the project open; undefined for a button that is never pressed
function pressedOf(
  command: RibbonCommand,
  state: { library: boolean; pen: PenState | undefined; listsShown: boolean; open: boolean },
): boolean | undefined {
  const [name, value] = (command.action ?? '').split(':');
  const pen = state.pen;

  switch (name ?? '') {
    case 'library':
      return state.library;
    case 'toggleLists':
      return state.listsShown;
    case 'recent':
      return state.open;
    case 'pen':
      return pen !== undefined && pen.on && !pen.highlighter && pen.color === Number(value);
    case 'highlighter':
      return pen !== undefined && pen.on && pen.highlighter && pen.color === Number(value);
    case 'width':
      return pen !== undefined && pen.on && pen.width === Number(value);
    default:
      return undefined;
  }
}

// One button of the tool bar or of a fixed tab: its icon, a word for some, pressed for the active
// tool or the state it sets
function CommandButton({
  command,
  pressed,
  disabled,
  onPress,
}: {
  command: RibbonCommand;
  pressed: boolean | undefined;
  disabled: boolean;
  onPress: () => void;
}): ReactElement {
  const Icon = command.icon;

  return (
    <button
      type="button"
      className={command.text === undefined ? 'ribbon-button' : 'ribbon-button ribbon-labelled'}
      aria-label={command.label}
      title={
        disabled && command.action === 'recent'
          ? `${command.label}: open now`
          : disabled
            ? command.needs === 'desktop'
              ? `${command.label}: in the desktop app`
              : `${command.label}: select something first`
            : command.label
      }
      aria-pressed={pressed}
      aria-disabled={disabled ? true : undefined}
      // A press on it is not outside the library, which it opens and closes itself
      onClick={disabled ? undefined : onPress}
    >
      <Icon />
      {command.text !== undefined && <span aria-hidden="true">{command.text}</span>}
    </button>
  );
}
