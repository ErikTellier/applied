// The dock (docs/specs/one-simple-app.md, items 2 and 3): one block of six at the board's bottom centre:
// Select, Shape, Arrow, Text, Note, then Everything else, whose card (everything.tsx) has the others; they
// keep their keys. A database page has the same six places, its own objects in them; a variables page has no
// dock. The tool in use is filled with the accent; one that is in the card lights the last button. React,
// outside the board's loop: it renders when the tool or the Shape's kind changes, never per frame.
import { useCallback, useEffect, useState, type ReactElement } from 'react';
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
 *   - shape:      the Shape tool's kind (toolSettings.shapes.shape): its icon, and the tool
 *                 its button takes (the last shape chosen)
 *   - database:   whether the page is a database's, whose own tools take the place of the shapes
 *                 (docs/specs/database-diagram.md, item 4)
 *   - onTool:     a tool made the one in use (engine.setTool)
 *   - onImage:    a picture: the image file picker opened
 *   - onIcons:    the icon library opened
 *   - onTable:    a small table added, its first cell opened; left out where there is none
 *   - onDone:     the keyboard given back to the board once the card is closed
 */
export interface DockProps {
  tool: Tool;
  shape: ShapeKind;
  database?: boolean;
  onTool: (tool: Tool) => void;
  onImage: () => void;
  onIcons: () => void;
  onTable?: (() => void) | undefined;
  onDone?: (() => void) | undefined;
}

const everything = loadedOnce(
  () => import('./everything.js').then((module) => module.Everything),
  null,
  {
    into: '.everything input',
    close: ({ onClose }) => {
      onClose(true);
    },
  },
);

interface Place {
  tool: Tool;
  label: string;
  d: string;
  /** The tools it is lit for, itself alone by default. */
  lit?: readonly Tool[];
}

// A database page's objects, in the shapes' places (database/icons.ts's paths, which come with the page)
const TABLES: readonly Place[] = [
  { tool: 'table', label: 'Table (T)', d: PATHS.table },
  { tool: 'relation', label: 'Relation (R)', d: PATHS.relation },
  { tool: 'text', label: 'Text (X)', d: PATHS.text },
];

const placesOf = (shape: ShapeKind): readonly Place[] => [
  {
    tool: shapeToolOf(shape),
    label: 'Shape (R, O, D)',
    d: PATHS[shape],
    lit: ['rectangle', 'ellipse', 'diamond'],
  },
  { tool: 'arrow', label: 'Arrow (A)', d: PATHS.arrow, lit: ['arrow', 'line'] },
  { tool: 'text', label: 'Text (T)', d: PATHS.text },
];

/**
 * Dock
 *
 * Args:    props: DockProps
 * Returns: the six buttons, and the card over the last while it is open
 */
export function Dock({
  tool,
  shape,
  database = false,
  onTool,
  onImage,
  onIcons,
  onTable,
  onDone,
}: DockProps): ReactElement {
  const [open, setOpen] = useState(false);
  const places: readonly Place[] = [
    { tool: 'select', label: 'Select (V)', d: PATHS.select },
    ...(database ? TABLES : placesOf(shape)),
    { tool: 'note', label: 'Note (N)', d: PATHS.note },
  ];
  const isLit = ({ tool: own, lit = [own] }: Place): boolean => lit.includes(tool);
  const close = useCallback(
    (done: boolean) => {
      setOpen(false);

      if (done) {
        onDone?.();
      }
    },
    [onDone],
  );

  // The / key, but in a text being written: a line nothing is written in yet is none
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      const { target } = event;
      const typing =
        target instanceof HTMLElement &&
        (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName)) &&
        !(
          target instanceof HTMLInputElement &&
          target.value === '' &&
          target.closest('.writing-line')
        );

      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !typing) {
        event.preventDefault();
        event.stopPropagation();
        setOpen(true);
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  return (
    <div className="shell-dock">
      <div role="toolbar" aria-label="Tools" className="shell-dock-block">
        {places.map((place) => (
          <ToolButton
            key={place.label}
            label={place.label}
            d={place.d}
            on={isLit(place)}
            press={() => {
              onTool(place.tool);
            }}
          />
        ))}
        <button
          type="button"
          className="shell-dock-button"
          aria-label="Everything else (/)"
          title="Everything else (/)"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-pressed={!places.some(isLit)}
          onClick={() => {
            setOpen(!open);
          }}
        >
          <PathIcon d={PATHS.plus} />
        </button>
        {open && (
          <everything.Slot
            database={database}
            onClose={close}
            onTool={onTool}
            onImage={onImage}
            onIcons={onIcons}
            onTable={onTable}
          />
        )}
      </div>
    </div>
  );
}

// A tool's button: its name and key in the tooltip and the label, pressed while it is in use
function ToolButton({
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
