// The dock (docs/specs/whiteboard-shell.md, §3): four detached blocks at the board's bottom centre,
// as on the design canvas ("Applied interface", page 2). Insert, a dark + alone, opens a menu of
// Image, Icon and Page card; Move and draw holds Select, Hand and Draw; the page's tools (the only
// block that changes with the page's kind) hold, on a whiteboard, Shapes, Arrow, Text and Frame;
// Note stands alone. The tool in use is filled with the accent. React, outside the board's loop:
// it renders when the tool or the Shapes' kind changes, never per frame.
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { Tool } from '../../board/shell-store.js';
import { shapeToolOf, type ShapeKind } from '../../board/tool-settings.js';
import { loadedOnce } from '../loaded.js';
import { PATHS, PathIcon } from './dock-icons.js';
import './dock.css';

/**
 * DockProps
 *
 * Usage:  what the dock shows, and the commands it gives.
 * Fields:
 *   - tool:       the tool in use (shell.tool)
 *   - shape:      the Shapes tool's kind (toolSettings.shapes.shape): its icon, and the tool
 *                 the Shapes button takes (the last shape chosen)
 *   - database:   whether the page is a database's, whose own tools take the place of the shapes
 *                 (docs/specs/database-diagram.md, item 4)
 *   - onTool:     a tool made the one in use (engine.setTool)
 *   - onImage:    Insert › Image: the image file picker opened
 *   - onTable:    Insert › Table: a small table added, its first cell opened; left out where there is none
 *   - onIcons:    Insert › Icon: the icon library opened
 *   - onPageCard: Insert › Page card; left out, the item is disabled and says how cards are made
 *                 (a page dragged from the tree)
 *   - onDone:     the keyboard given back to the board once a menu item ran
 */
export interface DockProps {
  tool: Tool;
  shape: ShapeKind;
  database?: boolean;
  onTool: (tool: Tool) => void;
  onImage: () => void;
  onIcons: () => void;
  onTable?: (() => void) | undefined;
  onPageCard?: (() => void) | undefined;
  onDone?: (() => void) | undefined;
}

// A database page's tools, fetched with the first one: a whiteboard's first script does without them
const databaseTools = loadedOnce(() =>
  import('./database-tools.js').then((module) => module.DatabaseTools),
);

// The shapes' tools: Shapes is pressed for any of them
const SHAPE_TOOLS: ReadonlySet<Tool> = new Set<Tool>(['rectangle', 'ellipse', 'diamond']);

/**
 * Dock
 *
 * Args:    props: DockProps
 * Returns: the four blocks, and the Insert menu above its + while open
 */
export function Dock({
  tool,
  shape,
  database = false,
  onTool,
  onImage,
  onIcons,
  onTable,
  onPageCard,
  onDone,
}: DockProps): ReactElement {
  const [insertOpen, setInsertOpen] = useState(false);

  // "/" on the board, or in a line nothing is written in yet, opens the Insert menu
  // (docs/specs/one-simple-app.md, item 21)
  useEffect(() => {
    const slash = (event: KeyboardEvent): void => {
      const { target } = event;

      if (
        event.key === '/' &&
        !event.ctrlKey &&
        !event.metaKey &&
        (target instanceof HTMLCanvasElement ||
          (target instanceof HTMLInputElement &&
            target.value === '' &&
            target.closest('.writing-line')))
      ) {
        event.preventDefault();
        event.stopPropagation();
        setInsertOpen(true);
      }
    };
    window.addEventListener('keydown', slash, true);
    return () => {
      window.removeEventListener('keydown', slash, true);
    };
  }, []);

  return (
    <div className="shell-dock">
      <div role="toolbar" aria-label="Insert" className="shell-dock-block">
        <button
          type="button"
          className="shell-dock-button insert"
          aria-label="Insert"
          title="Insert: image, table, icon, page card (/)"
          aria-haspopup="menu"
          aria-expanded={insertOpen}
          onClick={() => {
            setInsertOpen((open) => !open);
          }}
        >
          <PathIcon d={PATHS.plus} width={2.4} />
        </button>
        {insertOpen && (
          <InsertMenu
            onClose={() => {
              setInsertOpen(false);
            }}
            onImage={onImage}
            onIcons={onIcons}
            onTable={onTable}
            onPageCard={onPageCard}
            onDone={onDone}
          />
        )}
      </div>
      <div role="toolbar" aria-label="Move and draw" className="shell-dock-block">
        <ToolButton
          label="Select (V)"
          d={PATHS.select}
          on={tool === 'select'}
          press={() => {
            onTool('select');
          }}
        />
        <ToolButton
          label="Hand (H)"
          d={PATHS.hand}
          on={tool === 'hand'}
          press={() => {
            onTool('hand');
          }}
        />
        <ToolButton
          label="Draw (P)"
          d={PATHS.draw}
          on={tool === 'pencil'}
          press={() => {
            onTool('pencil');
          }}
        />
      </div>
      <div role="toolbar" aria-label="The page's tools" className="shell-dock-block page-tools">
        {database ? (
          <databaseTools.Slot tool={tool} onTool={onTool} />
        ) : (
          <>
            <ToolButton
              label="Shapes (R, O, D)"
              d={PATHS[shape]}
              on={SHAPE_TOOLS.has(tool)}
              press={() => {
                onTool(shapeToolOf(shape));
              }}
            />
            <ToolButton
              label="Arrow (A)"
              d={PATHS.arrow}
              on={tool === 'arrow' || tool === 'line'}
              press={() => {
                onTool('arrow');
              }}
            />
            <ToolButton
              label="Text (T)"
              d={PATHS.text}
              on={tool === 'text'}
              press={() => {
                onTool('text');
              }}
            />
            <ToolButton
              label="Frame (F)"
              d={PATHS.frame}
              on={tool === 'frame'}
              press={() => {
                onTool('frame');
              }}
            />
          </>
        )}
      </div>
      <div role="toolbar" aria-label="Note" className="shell-dock-block">
        <ToolButton
          label="Note (N)"
          d={PATHS.note}
          on={tool === 'note'}
          press={() => {
            onTool('note');
          }}
        />
      </div>
    </div>
  );
}

/** A tool's button: its name and key in the tooltip and the label, pressed while it is in use. */
export function ToolButton({
  label,
  d,
  on,
  press,
}: {
  label: string;
  d: string;
  on: boolean;
  press: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="shell-dock-button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      onClick={press}
    >
      <PathIcon d={d} />
    </button>
  );
}

// The Insert menu, above its +: closed by a pick, Escape or a press outside it
function InsertMenu({
  onClose,
  onImage,
  onIcons,
  onTable,
  onPageCard,
  onDone,
}: {
  onClose: () => void;
  onImage: () => void;
  onIcons: () => void;
  onTable: (() => void) | undefined;
  onPageCard: (() => void) | undefined;
  onDone: (() => void) | undefined;
}): ReactElement {
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const outside = (event: PointerEvent): void => {
      const block = menu.current?.parentElement;

      if (block && event.target instanceof Node && !block.contains(event.target)) {
        onClose();
      }
    };
    const escape = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
        onDone?.();
      }
    };

    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', escape, true);
    menu.current?.querySelector<HTMLButtonElement>('button:not([aria-disabled="true"])')?.focus();

    return () => {
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', escape, true);
    };
  }, [onClose, onDone]);

  const pick = (run: () => void) => () => {
    onClose();
    run();
    onDone?.();
  };

  // What opens takes the keyboard itself
  const pickThen = (run: () => void) => () => {
    onClose();
    run();
  };

  return (
    <div ref={menu} role="menu" aria-label="Insert" className="shell-dock-menu">
      <MenuItem label="Image" d={PATHS.image} run={pick(onImage)} />
      {onTable && <MenuItem label="Table" d={PATHS.table} run={pickThen(onTable)} />}
      <MenuItem label="Icon" shortcut="I" d={PATHS.icon} run={pick(onIcons)} />
      <MenuItem
        label="Page card"
        d={PATHS.pageCard}
        run={onPageCard ? pick(onPageCard) : undefined}
        hint="Drag a page from the tree"
      />
    </div>
  );
}

// An item of the Insert menu: its icon, name and key; inert without a command, its hint in
// the tooltip then
function MenuItem({
  label,
  shortcut,
  d,
  run,
  hint,
}: {
  label: string;
  shortcut?: string;
  d: string;
  run: (() => void) | undefined;
  hint?: string;
}): ReactElement {
  const key: ReactNode = shortcut ? <span className="shell-dock-menu-key">{shortcut}</span> : null;

  return (
    <button
      type="button"
      role="menuitem"
      aria-label={label}
      className="shell-dock-menu-item"
      // aria-disabled rather than disabled, so its tooltip still shows how cards are made
      aria-disabled={run === undefined}
      title={run === undefined ? hint : shortcut ? `${label} (${shortcut})` : label}
      onClick={run}
    >
      <PathIcon d={d} size={16} />
      <span className="shell-dock-menu-label">{label}</span>
      {key}
    </button>
  );
}
