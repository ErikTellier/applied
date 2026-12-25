// Everything else (docs/specs/one-simple-app.md, item 2): the card the dock's last button and the / key
// open, with every tool and object that is not one of the five beside it. A field finds one by its name or
// by a word one would use; Enter takes the first. Fetched when it is first opened.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { Tool } from '../../board/shell-store.js';
import { ICONS } from '../../database/icons.js';
import { PATHS, PathIcon } from './dock-icons.js';
import './everything.css';

/** What the card runs beside the tools. */
export interface EverythingRuns {
  onTool: (tool: Tool) => void;
  onImage: () => void;
  onIcons: () => void;
  onTable?: (() => void) | undefined;
}

interface Tile {
  name: string;
  /** The words that find it too. */
  words: string;
  d: string;
  keys?: string;
  /** Left out for what is not made from here: its tip says how. */
  run?: ((on: EverythingRuns) => void) | undefined;
  tip?: string;
}

const tool =
  (name: Tool) =>
  (on: EverythingRuns): void => {
    on.onTool(name);
  };

const DRAWN: readonly Tile[] = [
  {
    name: 'Frame',
    words: 'screen phone slide page prototype',
    d: PATHS.frame,
    keys: 'F',
    run: tool('frame'),
  },
  {
    name: 'Pencil',
    words: 'draw pen highlighter sketch hand',
    d: PATHS.draw,
    keys: 'P',
    run: tool('pencil'),
  },
  {
    name: 'Eraser',
    words: 'rub out delete pencil stroke rubber',
    d: PATHS.eraser,
    keys: 'E',
    run: tool('eraser'),
  },
  {
    name: 'Ellipse',
    words: 'circle round oval shape',
    d: PATHS.ellipse,
    keys: 'O',
    run: tool('ellipse'),
  },
  {
    name: 'Diamond',
    words: 'decision choice shape',
    d: PATHS.diamond,
    keys: 'D',
    run: tool('diamond'),
  },
  { name: 'Line', words: 'straight stroke', d: PATHS.straight, keys: 'L', run: tool('line') },
  {
    name: 'Table',
    words: 'cells rows columns grid spreadsheet list',
    d: PATHS.table,
    run: (on) => {
      on.onTable?.();
    },
  },
];
const DATABASE: readonly Tile[] = [
  { name: 'Enum', words: 'list values choices', d: ICONS.enum, keys: 'E', run: tool('enum') },
  { name: 'Named type', words: 'domain scalar', d: ICONS.type, keys: 'Y', run: tool('type') },
  { name: 'Group', words: 'zone area schema', d: ICONS.group, keys: 'G', run: tool('group') },
];
const PUT: readonly Tile[] = [
  {
    name: 'Picture',
    words: 'image photo file import',
    d: PATHS.image,
    run: (on) => {
      on.onImage();
    },
  },
  {
    name: 'Icon or prefab',
    words: 'insert library symbol component calculation copy',
    d: PATHS.icon,
    keys: 'I',
    run: (on) => {
      on.onIcons();
    },
  },
  {
    name: 'Page card',
    words: 'link tile',
    d: PATHS.pageCard,
    tip: 'Drag a page from the tree',
  },
  {
    name: 'Remark',
    words: 'comment pin ask question note thread',
    d: 'M4.5 5h15v11.5h-8L7 20.5v-4H4.5z',
    keys: 'C',
    run: tool('remark'),
  },
  { name: 'Hand', words: 'move pan board space', d: PATHS.hand, keys: 'H', run: tool('hand') },
];

/**
 * Everything
 *
 * Args:    database: whether the page is a database's; onClose: closes the card, `done` when the keyboard
 *          goes back to the board; the rest: what a tile runs
 * Returns: the card: its field, then the tiles found
 */
export function Everything({
  database,
  onClose,
  ...runs
}: EverythingRuns & { database: boolean; onClose: (done: boolean) => void }): ReactElement {
  const [typed, setTyped] = useState('');
  const card = useRef<HTMLDivElement>(null);
  const words = typed.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  const tiles = [...(database ? DATABASE : DRAWN), ...PUT].filter(({ name, words: others }) =>
    words.every((word) =>
      `${name} ${others}`
        .toLowerCase()
        .split(' ')
        .some((one) => one.startsWith(word)),
    ),
  );
  const take = (tile: Tile | undefined): void => {
    if (tile?.run) {
      onClose(true);
      tile.run(runs);
    }
  };

  useEffect(() => {
    const outside = (event: PointerEvent): void => {
      const block = card.current?.parentElement;

      if (block && event.target instanceof Node && !block.contains(event.target)) {
        onClose(false);
      }
    };

    window.addEventListener('pointerdown', outside, true);
    return () => {
      window.removeEventListener('pointerdown', outside, true);
    };
  }, [onClose]);

  return (
    <div
      ref={card}
      role="dialog"
      aria-label="Everything else"
      className="everything"
      onKeyDown={(event) => {
        // The board's own letters stay out of the card
        event.stopPropagation();

        if (event.key === 'Escape') {
          event.preventDefault();
          onClose(true);
        }
      }}
    >
      <input
        type="text"
        aria-label="Find a tool or an object"
        placeholder="Anything else"
        autoComplete="off"
        spellCheck={false}
        value={typed}
        ref={(field) => {
          field?.focus();
        }}
        onChange={(event) => {
          setTyped(event.target.value);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            take(tiles.find(({ run }) => run));
          }
        }}
      />
      <div className="everything-tiles">
        {tiles.map((tile) => (
          <button
            key={tile.name}
            type="button"
            aria-label={tile.name}
            aria-disabled={tile.run === undefined}
            title={tile.tip ?? (tile.keys ? `${tile.name} (${tile.keys})` : tile.name)}
            onClick={() => {
              take(tile);
            }}
          >
            <PathIcon d={tile.d} size={18} />
            <span>{tile.name}</span>
          </button>
        ))}
        {tiles.length === 0 && <p>Nothing has this name.</p>}
      </div>
    </div>
  );
}
