// The shell's top bar (docs/specs/whiteboard-shell.md, Key functionality 1): over the board alone,
// between the tree and the inspector, a thin quiet row that replaces the title bar and the ribbon's
// fixed bar. Its left holds what moves between pages and through the history (Back, Forward, Undo,
// Redo), its middle the path of the page shown (its folders, the pages above it, then its title,
// the pages above clickable to open them). A panel hidden leaves its button at the end it was on
// (docs/specs/layers-and-modes.md, item 11). Everything else lives next to what it acts on, or in
// Ctrl+K. Play is there only in Advanced while the
// inspector, whose header has it, is hidden (docs/specs/variables-and-prefabs.md, item 34). A path too long for the bar folds the names between its ends into "…", which lists them (docs/specs/top-bar-path.md,
// page-tree-nesting.md).
import { useEffect, useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { DEFAULT_PAGE_TITLE } from '@applied/contracts/title';
import { BackIcon, ForwardIcon, ListsIcon, RedoIcon, UndoIcon } from '../icons.js';
import { ListMenu } from '../list-menu.js';
import { PageIcon } from '../page-icon.js';
import { InspectorButton, PlayButton } from './panel-buttons.js';
import { FolderIcon } from './tree-icons.js';
import './top-bar.css';

/**
 * TopBarProps
 *
 * Usage:  what the top bar shows and runs.
 * Fields:
 *   - folders, ancestors, title: the path of the page shown (the folders it lies in, its section
 *     first, the pages above it with the top one first, its title)
 *   - onOpenPage: opens a page above the one shown, from its crumb
 *   - treeShown, inspectorShown: whether the tree and the inspector are shown (their buttons
 *     then are in their own headers, not here)
 *   - canBack, canForward: whether Back and Forward lead somewhere
 *   - onTree, onBack, onForward, onUndo, onRedo, onInspector: what each button runs
 *   - onPlay: Play pressed, from the screen selected or the page's first one; left out in
 *     Simplified, and while the inspector's header has the button
 */
export interface TopBarProps {
  folders: readonly string[];
  ancestors: readonly { id: number; title: string }[];
  title: string;
  onOpenPage: (id: number) => void;
  treeShown: boolean;
  inspectorShown: boolean;
  canBack: boolean;
  canForward: boolean;
  onTree: () => void;
  onBack: () => void;
  onForward: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onInspector: () => void;
  onPlay?: (() => void) | undefined;
}

/**
 * TopBar
 *
 * Args:    props: TopBarProps
 * Returns: the bar: its buttons (named with their keys, for the tooltip and screen readers) and the
 *          page's path
 * Purpose: the few commands used on every page stay one click away without a ribbon
 */
export function TopBar(props: TopBarProps): ReactElement {
  const button = (
    label: string,
    icon: ReactElement,
    run: () => void,
    options: { disabled?: boolean } = {},
  ): ReactElement => (
    <button
      type="button"
      className="top-bar-button"
      aria-label={label}
      title={label}
      disabled={options.disabled}
      // The board keeps the keyboard: a click here must not take its focus
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={run}
    >
      {icon}
    </button>
  );

  return (
    <header className="top-bar">
      {!props.treeShown && button('Show the tree (Ctrl+Shift+\\)', <ListsIcon />, props.onTree)}
      {button('Back (Alt+Left)', <BackIcon />, props.onBack, { disabled: !props.canBack })}
      {button('Forward (Alt+Right)', <ForwardIcon />, props.onForward, {
        disabled: !props.canForward,
      })}
      <span className="top-bar-divider" />
      {button('Undo (Ctrl+Z)', <UndoIcon />, props.onUndo)}
      {button('Redo (Ctrl+Y)', <RedoIcon />, props.onRedo)}
      <PagePath
        folders={props.folders}
        ancestors={props.ancestors}
        title={props.title}
        onOpenPage={props.onOpenPage}
      />
      <span className="top-bar-space" />
      {!props.inspectorShown && (
        <InspectorButton className="top-bar-button" shown={false} press={props.onInspector} />
      )}
      {props.onPlay && <PlayButton className="top-bar-button" press={props.onPlay} />}
    </header>
  );
}

// A name of the path: a folder (a name, not a link) or a page above the one shown (a link)
type Crumb =
  { kind: 'folder'; key: string; name: string } | { kind: 'page'; id: number; title: string };

/**
 * PagePath
 *
 * Args:    folders, ancestors, title: the path of the page shown, as TopBarProps has them;
 *          onOpenPage: opens a page above the one shown
 * Returns: the path, its names after the section folded into "…" from the top down while it does
 *          not fit in the bar (docs/specs/top-bar-path.md, page-tree-nesting.md item 7): the
 *          section, the name right above the page and the page shown always stay
 * Purpose: the browser's layout says whether the path fits; this only counts how many names to
 *          fold, starting again at none when the path or the bar's width changes
 */
function PagePath({
  folders,
  ancestors,
  title,
  onOpenPage,
}: {
  folders: readonly string[];
  ancestors: readonly { id: number; title: string }[];
  title: string;
  onOpenPage: (id: number) => void;
}): ReactElement {
  const nav = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(0);
  const crumbs: Crumb[] = [
    ...folders.map((name, at) => ({ kind: 'folder' as const, key: `folder-${String(at)}`, name })),
    ...ancestors.map((ancestor) => ({ kind: 'page' as const, ...ancestor })),
  ];
  // The names folded, for one path at one width: another path or width starts again at none
  const shape = `${String(width)}|${folders.join('/')}|${ancestors.map((ancestor) => ancestor.id).join(',')}|${title}`;
  const [fold, setFold] = useState({ shape, count: 0 });
  const folded = fold.shape === shape ? fold.count : 0;
  const most = Math.max(0, crumbs.length - 2);
  const [menu, setMenu] = useState<{ x: number; y: number }>();

  // The bar's width, measured again when the window or the columns beside it change
  useEffect(() => {
    const bar = nav.current?.parentElement;

    if (!bar) {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      setWidth(Math.round(entries[0]?.contentRect.width ?? 0));
    });
    observer.observe(bar);

    return () => {
      observer.disconnect();
    };
  }, []);

  // One more name folded after each layout while the path overflows and names are left to fold
  useLayoutEffect(() => {
    const box = nav.current;

    if (box && folded < most && box.scrollWidth > box.clientWidth) {
      setFold({ shape, count: folded + 1 });
    }
  }, [folded, most, shape]);

  // A crumb, as for the bar's buttons, keeps the keyboard on the board
  const keepFocus = (event: { preventDefault: () => void }): void => {
    event.preventDefault();
  };
  const first = crumbs.slice(0, 1);
  const hidden = crumbs.slice(1, 1 + folded);
  const shown = crumbs.slice(1 + folded);
  const crumb = (each: Crumb): ReactElement =>
    each.kind === 'folder' ? (
      <span key={each.key} className="top-bar-crumb">
        <span className="top-bar-folder" title={each.name}>
          {each.name}
        </span>
        <span className="top-bar-slash">/</span>
      </span>
    ) : (
      <span key={each.id} className="top-bar-crumb">
        <button
          type="button"
          className="top-bar-ancestor"
          title={each.title}
          onMouseDown={keepFocus}
          onClick={() => {
            onOpenPage(each.id);
          }}
        >
          {each.title}
        </button>
        <span className="top-bar-slash">/</span>
      </span>
    );

  return (
    <nav
      ref={nav}
      className={folded === most ? 'top-bar-path top-bar-path-tight' : 'top-bar-path'}
      aria-label="Path"
    >
      {first.map(crumb)}
      {hidden.length > 0 && (
        <span className="top-bar-crumb top-bar-crumb-folded">
          <button
            type="button"
            className="top-bar-more"
            aria-label="Show the hidden pages"
            aria-haspopup="menu"
            aria-expanded={menu !== undefined}
            onMouseDown={keepFocus}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setMenu({ x: box.left, y: box.bottom + 4 });
            }}
          >
            …
          </button>
          <span className="top-bar-slash">/</span>
        </span>
      )}
      {shown.map(crumb)}
      <span className="top-bar-title" title={title}>
        {title}
      </span>
      {menu && (
        <ListMenu
          x={menu.x}
          y={menu.y}
          label="Hidden pages"
          entries={hidden.map((each) =>
            each.kind === 'folder'
              ? {
                  kind: 'item' as const,
                  label: each.name,
                  icon: <FolderIcon color="currentColor" />,
                  disabled: true,
                  onPick: () => undefined,
                }
              : {
                  kind: 'item' as const,
                  label: each.title === '' ? DEFAULT_PAGE_TITLE : each.title,
                  icon: <PageIcon size={14} />,
                  onPick: () => {
                    setMenu(undefined);
                    onOpenPage(each.id);
                  },
                },
          )}
          onClose={() => {
            setMenu(undefined);
          }}
        />
      )}
    </nav>
  );
}
