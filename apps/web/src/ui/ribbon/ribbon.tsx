// The ribbon (docs/specs/notebook.md, Key functionality 6 and 7): text tabs, the fixed ones then
// the selection's in violet, over one line of buttons in a white rounded bar. The line holds the
// active tab's items; those that do not fit the window's width wrap out of sight and "…" shows
// them, the bar growing under the line. The chevron at the far right hides the line, the tabs
// staying, as Ctrl+F1 does.
import {
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { Tool } from '../../board/shell-store.js';
import { LIBRARY_TOGGLE } from '../icon-library.js';
import { ChevronIcon, MoreIcon } from '../icons.js';
import {
  commandsOf,
  RIBBON_TABS,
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
  children,
}: {
  active: RibbonTab | 'context';
  contextual: string | undefined;
  onTab: (tab: RibbonTab | 'context') => void;
  collapsed: boolean;
  onCollapse: () => void;
  children: ReactNode;
}): ReactElement {
  const line = useRef<HTMLDivElement>(null);
  const [wrapped, setWrapped] = useState(false);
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
    ...RIBBON_TABS.map((tab) => ({ key: tab, name: tab })),
    ...(contextual === undefined ? [] : [{ key: 'context' as const, name: contextual }]),
  ];

  return (
    <div className={collapsed ? 'ribbon ribbon-collapsed' : 'ribbon'}>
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
      {!collapsed && (
        <div
          ref={line}
          role="tabpanel"
          aria-label={active === 'context' ? contextual : active}
          className={expanded ? 'ribbon-line ribbon-line-expanded' : 'ribbon-line'}
        >
          <div className="ribbon-items">{children}</div>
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
      )}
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
    </div>
  );
}

/**
 * CommandItems
 *
 * Args:
 *   - tab:          the fixed tab whose buttons to draw
 *   - tool:         the active tool, its button pressed
 *   - library:      whether the icon library is open, its button pressed
 *   - hasSelection: whether something is selected (the buttons that need one disabled otherwise)
 *   - desktop:      whether the desktop app is there (the project's buttons disabled otherwise)
 *   - onTool:       a tool's button pressed; onAction: another's
 *
 * Returns: the tab's buttons, a divider between two groups
 */
export function CommandItems({
  tab,
  tool,
  library,
  hasSelection,
  desktop = false,
  onTool,
  onAction,
}: {
  tab: RibbonTab;
  tool: Tool;
  library: boolean;
  hasSelection: boolean;
  desktop?: boolean;
  onTool: (tool: Tool) => void;
  onAction: (action: RibbonAction) => void;
}): ReactElement {
  return (
    <>
      {commandsOf(tab).map((group, index) => (
        <div key={group[0]?.group} className="ribbon-group">
          {index > 0 && <div aria-hidden="true" className="ribbon-divider" />}
          {group.map((command) => (
            <CommandButton
              key={command.id}
              command={command}
              pressed={
                command.tool !== undefined
                  ? command.tool === tool
                  : command.action === 'library'
                    ? library
                    : undefined
              }
              disabled={
                (command.needs === 'selection' && !hasSelection) ||
                (command.needs === 'desktop' && !desktop)
              }
              onPress={() => {
                if (command.tool !== undefined) {
                  onTool(command.tool);
                } else if (command.action !== undefined) {
                  onAction(command.action);
                }
              }}
            />
          ))}
        </div>
      ))}
    </>
  );
}

// One button of a fixed tab: its icon, a word for some, pressed for the active tool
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
        disabled
          ? command.needs === 'desktop'
            ? `${command.label}: in the desktop app`
            : `${command.label}: select something first`
          : command.label
      }
      aria-pressed={pressed}
      aria-disabled={disabled ? true : undefined}
      // A press on it is not outside the library, which it opens and closes itself
      {...(command.action === 'library' ? { [LIBRARY_TOGGLE]: '' } : {})}
      onClick={disabled ? undefined : onPress}
    >
      <Icon />
      {command.text !== undefined && <span aria-hidden="true">{command.text}</span>}
    </button>
  );
}
