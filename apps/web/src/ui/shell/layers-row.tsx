// A row of the layers (docs/specs/layers-and-modes.md, items 21 to 28): its chevron, its object's icon and
// name, how many a group holds, the padlock and the eye. Drawn again only when what it shows changed,
// as the list draws its rows at each scroll (layers.tsx).
import {
  memo,
  type ComponentType,
  type DragEvent,
  type MouseEvent,
  type ReactElement,
} from 'react';
import {
  MAX_NAME_LENGTH,
  SHAPE_CARD,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_ENUM,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TABLE,
  SHAPE_TEXT,
  SHAPE_GRID,
} from '@applied/contracts/brick';
import { LAYOUT_COLUMN, LAYOUT_NONE, LAYOUT_ROW, unpackLayout } from '@applied/contracts/layout';
import type { LayerRow } from '../../api/layers.js';
import {
  DiamondIcon,
  ElbowArrowIcon,
  EllipseIcon,
  IconsIcon,
  ImageIcon,
  LayoutColumnIcon,
  LayoutGridIcon,
  LayoutRowIcon,
  LockIcon,
  NoteIcon,
  PencilIcon,
  RectangleIcon,
  TextIcon,
  SmallTableIcon,
} from '../action-icons.js';
import { HideIcon, ShowIcon } from '../icons.js';
import { PageIcon } from '../page-icon.js';
import type { Shown } from './layers-actions.js';
import { RenameField } from './page-tree.js';
import { FrameIcon } from './panel-icons.js';
import { GroupIcon } from './selection-icons.js';
import { DatabaseKindIcon, TreeFoldIcon } from './tree-icons.js';

// How far in a level is drawn, in pixels, and the first
const INDENT_PX = 16;
const PAD_PX = 4;

/** How far in a row of a depth starts, in pixels. */
export const indent = (depth: number): number => PAD_PX + depth * INDENT_PX;

// Each shape's name, for an object with neither a name nor a text, and its icon; a frame's is below
const KINDS: Record<number, { name: string; icon: ComponentType }> = {
  [SHAPE_RECTANGLE]: { name: 'Rectangle', icon: RectangleIcon },
  [SHAPE_ELLIPSE]: { name: 'Ellipse', icon: EllipseIcon },
  [SHAPE_NOTE]: { name: 'Note', icon: NoteIcon },
  [SHAPE_DIAMOND]: { name: 'Diamond', icon: DiamondIcon },
  [SHAPE_TEXT]: { name: 'Text', icon: TextIcon },
  [SHAPE_FRAME]: { name: 'Frame', icon: FrameIcon },
  [SHAPE_STROKE]: { name: 'Stroke', icon: PencilIcon },
  [SHAPE_IMAGE]: { name: 'Picture', icon: ImageIcon },
  [SHAPE_ICON]: { name: 'Icon', icon: IconsIcon },
  [SHAPE_CARD]: { name: 'Card', icon: PageIcon },
  [SHAPE_GRID]: { name: 'Table', icon: SmallTableIcon },
  [SHAPE_TABLE]: { name: 'Table', icon: DatabaseKindIcon },
  [SHAPE_ENUM]: { name: 'Type', icon: DatabaseKindIcon },
};

/**
 * kindOfObject
 *
 * Args:    kind: a brick's shape, or 'arrow'
 * Returns: what an object of that kind is called when it has neither a name nor a text, and its
 *          icon, as its row in the layers shows them (the context menu's "Select layer" too)
 */
export function kindOfObject(kind: number | 'arrow'): { name: string; icon: ComponentType } {
  return kind === 'arrow'
    ? { name: 'Arrow', icon: ElbowArrowIcon }
    : (KINDS[kind] ?? { name: 'Object', icon: RectangleIcon });
}

// What a row's object is called by its kind, and its icon; a frame that lays its children out shows how
function kindOf(row: LayerRow): { name: string; icon: ComponentType } {
  if ('group' in row) {
    return { name: 'Group', icon: GroupIcon };
  }

  if ('arrow' in row) {
    return { name: 'Arrow', icon: ElbowArrowIcon };
  }

  const kind = KINDS[row.shape] ?? { name: 'Object', icon: RectangleIcon };
  const mode = row.shape === SHAPE_FRAME ? unpackLayout(row.layout ?? 0).mode : LAYOUT_NONE;

  return mode === LAYOUT_NONE
    ? kind
    : {
        name: kind.name,
        icon:
          mode === LAYOUT_COLUMN
            ? LayoutColumnIcon
            : mode === LAYOUT_ROW
              ? LayoutRowIcon
              : LayoutGridIcon,
      };
}

const rowClass = (...names: (string | false)[]): string =>
  ['layers-row', ...names].filter(Boolean).join(' ');

// The chevron before a row's icon
const Fold = ({
  open,
  name,
  onFold,
}: {
  open: boolean;
  name: string;
  onFold: () => void;
}): ReactElement => (
  <button
    type="button"
    className={
      open ? 'page-tree-fold layers-fold page-tree-fold-open' : 'page-tree-fold layers-fold'
    }
    aria-label={`${open ? 'Fold' : 'Unfold'} ${name}`}
    tabIndex={-1}
    onClick={(event) => {
      event.stopPropagation();
      onFold();
    }}
    onDoubleClick={(event) => {
      event.stopPropagation();
    }}
  >
    <TreeFoldIcon />
  </button>
);

/** A row whose block is on its way: its place, nothing said. */
export const WaitingRow = (): ReactElement => (
  <li className="layers-row layers-waiting" aria-hidden="true" />
);

/**
 * ArrowsRow
 *
 * Args:    id: the line's; depth; count: how many arrows; open; current: the keyboard's line;
 *          onFold: pressed anywhere, it unfolds or folds
 * Returns: the row gathering the arrows of a frame or of the page (item 24)
 */
export const ArrowsRow = ({
  id,
  depth,
  count,
  open,
  current,
  onFold,
}: {
  id: string;
  depth: number;
  count: number;
  open: boolean;
  current: boolean;
  onFold: () => void;
}): ReactElement => (
  <li
    id={id}
    role="treeitem"
    aria-level={depth + 1}
    aria-expanded={open}
    aria-selected={false}
    aria-label="Arrows"
    className={rowClass(current && 'layers-current')}
    style={{ paddingLeft: indent(depth) }}
    onClick={onFold}
  >
    <Fold open={open} name="Arrows" onFold={onFold} />
    <span className="layers-kind" aria-hidden="true">
      <ElbowArrowIcon />
    </span>
    <span className="layers-name">Arrows</span>
    <span className="page-tree-count layers-count">{count}</span>
  </li>
);

/**
 * LayerRowProps
 *
 * Usage:  what a row shows (Shown: its name, its text, hidden, locked), its line's id, its depth, what
 *         it unfolds, whether it is selected, the keyboard's, where a drop would go in, or being
 *         renamed; and what is done on it: its chevron, a press, a double press on its icon (brought
 *         in view), the pointer over it, its padlock or eye, its name changed, its menu, a drag.
 */
export interface LayerRowProps extends Shown {
  id: string;
  row: LayerRow;
  depth: number;
  fold: 'none' | 'open' | 'folded';
  selected: boolean;
  current: boolean;
  into: boolean;
  renaming: boolean;
  onFold: () => void;
  onPress: (event: MouseEvent) => void;
  onShow: () => void;
  onHover: (over: boolean) => void;
  onFlag: (which: 'hidden' | 'locked') => void;
  onStartRename: () => void;
  onRename: (name: string | undefined) => void;
  onMenu: (event: MouseEvent) => void;
  onDragStart: (event: DragEvent<HTMLElement>) => void;
}

// Whether a row is drawn as it was: its calls are made anew at each drawing, but act the same as long
// as what it shows and its line (its id) are the same
const sameRow = (was: LayerRowProps, is: LayerRowProps): boolean =>
  (Object.keys(is) as (keyof LayerRowProps)[]).every(
    (key) => key.startsWith('on') || was[key] === is[key],
  );

// A flag's button: shown at rest once set, fainter when a frame around sets it
const rowAction = (set: boolean, held: boolean): string =>
  `page-tree-row-action${set ? ' layers-set' : held ? ' layers-set layers-held' : ''}`;

/**
 * LayerRowView
 *
 * Args:    see LayerRowProps
 * Returns: the row of a brick, a group or an arrow
 */
export const LayerRowView = memo(function LayerRowView({
  id,
  row,
  depth,
  name,
  text,
  hidden,
  locked,
  held,
  prefab,
  fold,
  selected,
  current,
  into,
  renaming,
  onFold,
  onPress,
  onShow,
  onHover,
  onFlag,
  onStartRename,
  onRename,
  onMenu,
  onDragStart,
}: LayerRowProps): ReactElement {
  const kind = kindOf(row);
  const KindIcon = kind.icon;
  const label = name || text || kind.name;
  const flags = [
    {
      which: 'locked' as const,
      set: locked,
      word: locked ? 'Unlock' : 'Lock',
      keys: 'Ctrl+Shift+L',
      icon: <LockIcon open={!locked && !held} />,
    },
    {
      which: 'hidden' as const,
      set: hidden,
      word: hidden ? 'Show' : 'Hide',
      keys: 'Ctrl+Shift+H',
      icon: hidden ? <HideIcon /> : <ShowIcon />,
    },
  ];

  return (
    <li
      id={id}
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={selected}
      aria-expanded={fold === 'none' ? undefined : fold === 'open'}
      aria-label={label}
      className={rowClass(
        current && 'layers-current',
        selected && 'layers-selected',
        hidden && 'layers-hidden',
        into && 'page-tree-target',
      )}
      style={{ paddingLeft: indent(depth) }}
      draggable={!renaming && !('arrow' in row)}
      onDragStart={onDragStart}
      onPointerEnter={() => {
        onHover(true);
      }}
      onPointerLeave={() => {
        onHover(false);
      }}
      onClick={(event) => {
        if (!renaming) {
          onPress(event);
        }
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onMenu(event);
      }}
    >
      {fold === 'none' ? (
        <span className="layers-fold" />
      ) : (
        <Fold open={fold === 'open'} name={label} onFold={onFold} />
      )}
      <span className="layers-kind" aria-hidden="true" onDoubleClick={onShow}>
        <KindIcon />
      </span>
      {renaming ? (
        <RenameField
          value={name || text}
          label="Layer name"
          most={MAX_NAME_LENGTH}
          onDone={onRename}
        />
      ) : (
        <span
          className="layers-name"
          onPointerEnter={(event) => {
            // A name cut by the column's width shows whole in its tooltip
            const cell = event.currentTarget;
            cell.title = cell.scrollWidth > cell.clientWidth ? label : '';
          }}
          onDoubleClick={onStartRename}
        >
          {label}
        </span>
      )}
      {!renaming && prefab !== '' && (
        <span
          className={`layers-prefab layers-prefab-${prefab}`}
          role="img"
          aria-label={prefab === 'original' ? 'Prefab original' : 'Prefab copy'}
          title={prefab === 'original' ? 'Prefab original' : 'Prefab copy'}
        >
          {prefab === 'original' ? '◆' : '◇'}
        </span>
      )}
      {!renaming && 'group' in row && (
        <span className="page-tree-count layers-count">{row.holds}</span>
      )}
      {!renaming && (
        <span className="layers-flags">
          {flags.map(({ which, set, word, keys, icon }) => (
            <button
              key={which}
              type="button"
              className={rowAction(set, which === 'locked' && held)}
              aria-label={`${word} ${label}`}
              title={`${word} (${keys})`}
              tabIndex={-1}
              onClick={(event) => {
                event.stopPropagation();
                onFlag(which);
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
              }}
            >
              {icon}
            </button>
          ))}
        </span>
      )}
    </li>
  );
}, sameRow);
