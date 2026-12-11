// The inspector (docs/specs/inspector.md, Key functionality 1 to 8), drawn as the ribbon's
// selection tab since docs/specs/notebook.md: one line, its sections each a drop-down button whose
// panel opens under it (one at a time; a press elsewhere or Escape closes it), its actions plain
// buttons. While bricks are selected. Its head names them; its sections set their
// colour (with the arrows selected with them, docs/specs/diamond-and-colours.md), shape, fill,
// border, text size and alignment (docs/specs/free-text.md: eight sizes in two rows; a free text
// alone shows no shape, fill nor border; a frame no shape nor alignment, docs/specs/frames.md), a
// value pressed only when every brick has it; its actions duplicate them, change their place in
// the stacking order through the Order menu (docs/specs/stacking-order.md: four entries, their
// keys, an entry that would change nothing greyed) and delete them. The controls the bricks cannot store yet are shown disabled. Each group of
// buttons is one Tab stop, the arrows moving within it (a roving tab index); Escape gives the
// keyboard back to the board.
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ARROW_THICK,
  ARROW_THIN,
  ROUTE_CURVED,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
} from '@applied/contracts/arrow';
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  ALIGN_RIGHT,
  BORDER_NONE,
  BORDER_THICK,
  BORDER_THIN,
  BRICK_COLORS,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_FRAME,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import {
  DIRECTION_DOWN,
  DIRECTION_RIGHT,
  GRAPH_GAPS,
  isGraphMode,
  LAYOUT_COLUMN,
  LAYOUT_GAPS,
  LAYOUT_GRID,
  LAYOUT_LAYERS,
  LAYOUT_NONE,
  LAYOUT_PADDINGS,
  LAYOUT_RADIAL,
  LAYOUT_ROW,
  LAYOUT_TREE,
  MAX_LAYOUT_COLUMNS,
  MIN_LAYOUT_COLUMNS,
  unpackLayout,
} from '@applied/contracts/layout';
import { STROKE_HIGHLIGHTER, STROKE_PEN } from '@applied/contracts/stroke';
import { LOOK_PRESETS, type InspectorProperty } from '../board/inspector-edits.js';
import type { LineStyle } from '../board/rich-edits.js';
import { packLook, unpackLook } from '@applied/contracts/look';
import type { StackCommand } from '../board/stacking.js';
import { fetchImageInfo, originalUrl, type ImageInfo } from '../board/images.js';
import type {
  ArrowInspectorState,
  Common,
  InspectorState,
  PencilInspectorState,
  PortalAction,
  ShownInspector,
} from '../board/inspector-state.js';
import {
  AlignCenterIcon,
  AlignLeftIcon,
  AlignRightIcon,
  DeleteIcon,
  DiamondIcon,
  DownloadIcon,
  DuplicateIcon,
  LockIcon,
  EllipseIcon,
  ChevronIcon,
  OrderIcon,
  RectangleIcon,
} from './icons.js';
import { CurvedIcon, ElbowIcon, HeadPicker, StraightIcon } from './head-picker.js';
import { SOON } from './ribbon/commands.js';

/** The fills, in BRICK_FILLS' order: their names, colours and borders (the design's). */
export const FILLS = [
  { name: 'white', color: '#FFFFFF', border: '#D5D9DF' },
  { name: 'grey', color: '#ECEEF1', border: '#CDD1D7' },
  { name: 'blue', color: '#DCE8FF', border: '#B6C9EE' },
  { name: 'green', color: '#DDF3E4', border: '#B8DCC4' },
  { name: 'yellow', color: '#FFF1C2', border: '#E8D48F' },
  { name: 'orange', color: '#FFE6D1', border: '#F0C9A4' },
  { name: 'pink', color: '#FDE0E6', border: '#EDBCC7' },
  { name: 'purple', color: '#ECE3FF', border: '#CEBFF0' },
] as const;

/** The colours, in BRICK_COLORS' order: their names and their CSS colours. */
export const COLORS = ['Ink', 'Grey', 'Blue', 'Green', 'Amber', 'Orange', 'Red', 'Violet'].map(
  (name, index) => ({
    name,
    color: `#${(BRICK_COLORS[index] ?? 0).toString(16).padStart(6, '0').toUpperCase()}`,
  }),
);

/** The text sizes, in TEXT_SIZES' order: the body's row, then the headings' (docs/specs/free-text.md). */
const BODY_SIZES = ['S', 'M', 'L', 'XL'];
const HEADING_SIZES = [
  { text: 'H3', label: 'Heading 3' },
  { text: 'H2', label: 'Heading 2' },
  { text: 'H1', label: 'Heading 1' },
  { text: 'D', label: 'Display' },
];

/** The alignments, by value, and their icons. */
const ALIGNS = [
  { name: 'Align left', value: ALIGN_LEFT, icon: AlignLeftIcon },
  { name: 'Align center', value: ALIGN_CENTER, icon: AlignCenterIcon },
  { name: 'Align right', value: ALIGN_RIGHT, icon: AlignRightIcon },
] as const;

/** The shapes the Shape row turns a brick into, by value, and their icons. */
const SHAPES = [
  { name: 'Rectangle', value: SHAPE_RECTANGLE, icon: RectangleIcon },
  { name: 'Ellipse', value: SHAPE_ELLIPSE, icon: EllipseIcon },
  { name: 'Diamond', value: SHAPE_DIAMOND, icon: DiamondIcon },
] as const;

// A button of a group: its name, its text or its look, whether pressed, what it does (none: to
// come, disabled)
interface ButtonSpec {
  label: string;
  text?: string;
  icon?: ReactElement;
  color?: string;
  border?: string;
  pressed?: boolean;
  press?: (() => void) | undefined;
}

// A group's name, saying when the bricks differ
const named = (label: string, value: Common<unknown>): string =>
  value === 'mixed' ? `${label} (mixed)` : label;

// The buttons of one group: one Tab stop (the pressed one, else the first), the arrows, Home and
// End moving among them
function ButtonGroup({
  label,
  kind,
  buttons,
  keepFocus = false,
}: {
  label: string;
  kind: 'swatches' | 'dots' | 'segments' | 'chips';
  buttons: ButtonSpec[];
  /** A press leaves the keyboard where it was: a text being written stays open. */
  keepFocus?: boolean;
}): ReactElement {
  const [focused, setFocused] = useState<number | undefined>(undefined);
  const stop =
    focused ??
    Math.max(
      0,
      buttons.findIndex((button) => button.pressed),
    );
  const count = buttons.length;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? count - 1
          : step === 0
            ? undefined
            : (stop + step + count) % count;

    if (next === undefined) {
      return;
    }

    event.preventDefault();
    setFocused(next);
    event.currentTarget.querySelectorAll('button')[next]?.focus();
  };

  return (
    <div role="group" aria-label={label} className={`inspector-${kind}`} onKeyDown={onKeyDown}>
      {buttons.map((button, i) => (
        <button
          key={button.label}
          type="button"
          aria-label={button.text === undefined ? button.label : undefined}
          className={button.icon === undefined ? undefined : 'inspector-icon-segment'}
          aria-pressed={button.press === undefined ? undefined : (button.pressed ?? false)}
          aria-disabled={button.press === undefined ? true : undefined}
          title={button.press === undefined ? SOON : button.label}
          tabIndex={i === stop ? 0 : -1}
          style={
            button.color === undefined
              ? undefined
              : { background: button.color, borderColor: button.border }
          }
          onFocus={() => {
            setFocused(i);
          }}
          onMouseDown={
            keepFocus
              ? (event) => {
                  event.preventDefault();
                }
              : undefined
          }
          onClick={button.press}
        >
          {button.icon ?? button.text}
        </button>
      ))}
    </div>
  );
}

// The section whose panel is open, one at a time, and how to open another
const OpenPanel = createContext<{ open: string | undefined; setOpen: (title?: string) => void }>({
  open: undefined,
  setOpen: () => undefined,
});

// A press in a panel keeps the keyboard where it is: an open text stays open; a field takes it
const keepKeyboard = (event: MouseEvent): void => {
  if (!(event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement)) {
    event.preventDefault();
  }
};

// A panel under its button, drawn over the board (fixed, so the line's clipping of what wraps
// does not cut it): its title and its controls. A press outside it and its button, or Escape, closes it
function Panel({
  anchor,
  label,
  className,
  role = 'group',
  onClose,
  children,
}: {
  anchor: HTMLElement | null;
  label: string;
  className: string;
  role?: 'group' | 'menu';
  onClose: () => void;
  children: ReactNode;
}): ReactElement {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    const box = anchor?.getBoundingClientRect();
    const width = panel.current?.offsetWidth ?? 0;

    if (box) {
      setPlace({
        left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)),
        top: box.bottom + 6,
      });
    }
  }, [anchor]);

  useEffect(() => {
    const onPress = (event: PointerEvent): void => {
      const target = event.target;

      if (
        target instanceof Node &&
        !panel.current?.contains(target) &&
        !(anchor?.contains(target) ?? false)
      ) {
        onClose();
      }
    };

    document.addEventListener('pointerdown', onPress, true);

    return () => {
      document.removeEventListener('pointerdown', onPress, true);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={panel}
      role={role}
      aria-label={label}
      className={className}
      style={{ left: place.left, top: place.top }}
      onMouseDown={keepKeyboard}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          onClose();
          anchor?.focus();
        }
      }}
    >
      {children}
    </div>
  );
}

// A section of the line: a button with its title; pressed, its panel with its controls
function Section({
  title,
  label = title,
  children,
}: {
  title: string;
  label?: string;
  children: ReactNode;
}): ReactElement {
  const { open, setOpen } = useContext(OpenPanel);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const shown = open === title;

  return (
    <div className="inspector-section">
      <button
        ref={setButton}
        type="button"
        className="ribbon-button ribbon-labelled ribbon-drop"
        aria-label={label}
        aria-haspopup="true"
        aria-expanded={shown}
        onClick={() => {
          setOpen(shown ? undefined : title);
        }}
      >
        <span>{title}</span>
        <ChevronIcon />
      </button>
      {shown && (
        <Panel
          anchor={button}
          label={label}
          className="inspector-panel"
          onClose={() => {
            setOpen(undefined);
          }}
        >
          <h3>{title}</h3>
          {children}
        </Panel>
      )}
    </div>
  );
}

// A 34 px icon button of the card (none: to come, disabled)
function IconButton({
  label,
  icon,
  press,
  danger = false,
  disabled,
}: {
  label: string;
  icon: ReactElement;
  press?: (() => void) | undefined;
  danger?: boolean;
  /** Why it does nothing now, for a button that is not to come (a locked object's Delete). */
  disabled?: string | undefined;
}): ReactElement {
  const off = press === undefined || disabled !== undefined;

  return (
    <button
      type="button"
      className={danger ? 'inspector-icon inspector-danger' : 'inspector-icon'}
      aria-label={label}
      aria-disabled={off ? true : undefined}
      title={disabled ?? (press === undefined ? SOON : label)}
      onClick={off ? undefined : press}
    >
      {icon}
    </button>
  );
}

/**
 * Inspector
 *
 * Args:
 *   - state:  what the bricks selected have
 *   - onEdit: called with the property pressed and its value
 *   - onDuplicate, onDelete: the actions pressed
 *   - onOrder: a command of the Order menu chosen; orderable: which would change something,
 *              read when the menu opens
 *   - onGroup: Group or Ungroup pressed (docs/specs/groups.md)
 *   - onOriginalProportions: a picture's "Original proportions" pressed (docs/specs/images.md)
 *   - onReplaceIcon: an icon's "Replace icon…" pressed (docs/specs/icon-library.md)
 *   - onPortal: Make diagram, Open or Unpack pressed (docs/specs/portal-zoom.md, items 7 to 9)
 *   - onDone: Escape pressed, the keyboard to give back to the board
 *
 * Returns: the card
 */
export function Inspector({
  state,
  onEdit,
  onDuplicate,
  onDelete,
  onOrder,
  orderable,
  onGroup = () => undefined,
  onLock = () => undefined,
  onOriginalProportions = () => undefined,
  onReplaceIcon = () => undefined,
  onPortal = () => undefined,
  onDone,
}: {
  state: ShownInspector;
  onEdit: (property: InspectorProperty, value: number | boolean) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onOrder: (command: StackCommand) => void;
  orderable: () => Record<StackCommand, boolean>;
  onGroup?: (action: 'group' | 'ungroup') => void;
  onLock?: () => void;
  onOriginalProportions?: () => void;
  onReplaceIcon?: () => void;
  onPortal?: (action: PortalAction) => void;
  onDone: () => void;
}): ReactElement {
  const grouping = 'grouping' in state ? state.grouping : undefined;
  // A locked selection (docs/specs/lock.md): its name, Locked and Unlock in place of its look
  const locked = 'locked' in state && state.locked === true;
  const set = (property: InspectorProperty, value: number | boolean) => () => {
    onEdit(property, value);
  };
  // The Order menu's entries while it is open, which would change something
  const [ordering, setOrdering] = useState<Record<StackCommand, boolean> | undefined>(undefined);
  const [orderButton, setOrderButton] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState<string | undefined>(undefined);

  return (
    <OpenPanel.Provider value={{ open, setOpen }}>
      <aside
        aria-label="Inspector"
        className="inspector"
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onDone();
          }
        }}
        // A press keeps the keyboard where it is: an open text stays open; a field takes it
        onMouseDown={keepKeyboard}
      >
        {/* A group (docs/specs/groups.md): "Group" and the count of what it holds over the rows
          its members share, in place of their own head */}
        {grouping === 'ungroup' && (
          <Head name="Group" kind={'groupSummary' in state ? (state.groupSummary ?? '') : ''} />
        )}
        <div className={grouping === 'ungroup' ? 'inspector-grouped' : 'inspector-sections'}>
          {locked ? (
            <LockedSection state={state} onUnlock={onLock} />
          ) : !('kind' in state) ? (
            state.images ? (
              <ImageSections state={state} set={set} onOriginal={onOriginalProportions} />
            ) : state.icons ? (
              <IconSections state={state} set={set} onReplace={onReplaceIcon} />
            ) : (
              <BrickSections state={state} set={set} />
            )
          ) : state.kind === 'arrows' ? (
            <ArrowSections state={state} set={set} />
          ) : (
            <PencilSections state={state} set={set} />
          )}
        </div>

        {/* The Pencil's settings act on its next line, not on a selection */}
        {!('kind' in state && state.kind === 'pencil') && (
          <>
            {!locked && !('kind' in state) && <DiagramRow state={state} onPortal={onPortal} />}
            {grouping && (
              <button
                type="button"
                className="inspector-group"
                onClick={() => {
                  onGroup(grouping);
                }}
              >
                <span>{grouping === 'group' ? 'Group' : 'Ungroup'}</span>
                <kbd>{grouping === 'group' ? 'Ctrl+G' : 'Ctrl+Shift+G'}</kbd>
              </button>
            )}
            <div className="inspector-actions">
              <IconButton label="Duplicate (Ctrl+D)" icon={<DuplicateIcon />} press={onDuplicate} />
              {/* One picture: its original file (docs/specs/images.md) */}
              {'image' in state && state.image !== undefined && (
                <IconButton
                  label="Download the image"
                  icon={<DownloadIcon />}
                  press={download(state.image)}
                />
              )}
              <button
                ref={setOrderButton}
                type="button"
                className="inspector-icon"
                aria-label="Order"
                title="Order"
                aria-haspopup="menu"
                aria-expanded={ordering !== undefined}
                onClick={() => {
                  setOrdering(ordering ? undefined : orderable());
                }}
              >
                <OrderIcon />
              </button>
              <IconButton
                label={locked ? 'Unlock (Ctrl+Shift+L)' : 'Lock (Ctrl+Shift+L)'}
                icon={<LockIcon open={locked} />}
                press={onLock}
              />
              <IconButton
                label="Delete (Del)"
                icon={<DeleteIcon />}
                press={onDelete}
                danger
                disabled={locked ? 'Locked: unlock it to delete it' : undefined}
              />
            </div>
            {ordering && (
              <Panel
                anchor={orderButton}
                label="Order"
                role="menu"
                className="inspector-menu"
                onClose={() => {
                  setOrdering(undefined);
                }}
              >
                <OrderMenu
                  enabled={ordering}
                  onChoose={(command) => {
                    setOrdering(undefined);
                    onOrder(command);
                  }}
                />
              </Panel>
            )}
          </>
        )}
      </aside>
    </OpenPanel.Provider>
  );
}

// A press that downloads a picture's original file
const download = (hash: string) => (): void => {
  const link = document.createElement('a');
  link.href = originalUrl(hash);
  link.download = '';
  link.click();
};

// The pictures' names and sizes asked of the server, kept for the page's life
const infos = new Map<string, Promise<ImageInfo | undefined>>();

// A picture's name and size in pixels, once the server answered (docs/specs/images.md)
function useImageInfo(hash: string | undefined): ImageInfo | undefined {
  const [info, setInfo] = useState<{ hash: string; info: ImageInfo | undefined }>();

  useEffect(() => {
    if (hash === undefined) {
      return;
    }

    let current = true;
    let asked = infos.get(hash);

    if (!asked) {
      asked = fetchImageInfo(hash).catch(() => undefined);
      infos.set(hash, asked);
    }

    void asked.then((found) => {
      if (current) {
        setInfo({ hash, info: found });
      }
    });

    return () => {
      current = false;
    };
  }, [hash]);

  return info && info.hash === hash ? info.info : undefined;
}

// The Diagram row (docs/specs/portal-zoom.md): Open and Unpack for a portal selected alone, Make
// diagram for anything else, which draws a portal around it (or makes the frame one)
function DiagramRow({
  state,
  onPortal,
}: {
  state: InspectorState;
  onPortal: (action: PortalAction) => void;
}): ReactElement {
  if (state.portal > 0) {
    return (
      <div role="group" aria-label="Diagram" className="inspector-diagram">
        <button
          type="button"
          className="inspector-group"
          onClick={() => {
            onPortal('open');
          }}
        >
          <span>Open</span>
        </button>
        <button
          type="button"
          className="inspector-group"
          disabled={state.unpackRefused !== undefined}
          title={state.unpackRefused}
          onClick={() => {
            onPortal('unpack');
          }}
        >
          <span>Unpack</span>
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      className="inspector-group"
      onClick={() => {
        onPortal('make');
      }}
    >
      <span>Make diagram</span>
      <kbd>Ctrl+Alt+F</kbd>
    </button>
  );
}

// A count of pixels, its thousands apart: "1 200"
const pixels = (count: number): string => String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

// The pictures' sections (docs/specs/images.md): the name and size in pixels of one, Border (in
// the colour row once there is one), the angle, and Original proportions
function ImageSections({
  state,
  set,
  onOriginal,
}: {
  state: InspectorState;
  set: Setter;
  onOriginal: () => void;
}): ReactElement {
  const info = useImageInfo(state.image);
  const fileName = info?.name ?? '';
  const name =
    state.image === undefined
      ? `${String(state.count)} images`
      : fileName === ''
        ? 'Image'
        : fileName;
  const kind = info ? `Image · ${pixels(info.width)} × ${pixels(info.height)} px` : 'Image';

  return (
    <>
      <Head name={name} kind={kind} />
      <Section title="Border">
        <ButtonGroup
          label={named('Border width', state.border)}
          kind="segments"
          buttons={[
            { label: 'None', value: BORDER_NONE },
            { label: 'Thin', value: BORDER_THIN },
            { label: 'Thick', value: BORDER_THICK },
          ].map(({ label, value }) => ({
            label,
            text: label,
            pressed: state.border === value,
            press: set('border', value),
          }))}
        />
      </Section>
      {state.bordered && <ColourSection color={state.color} set={set} />}
      <AngleSection angle={state.angle} set={set} />
      <Section title="Size">
        <button type="button" className="inspector-group inspector-wide" onClick={onOriginal}>
          Original proportions
        </button>
      </Section>
    </>
  );
}

// An icon's sections (docs/specs/icon-library.md): its name and "Icon", its colour, and Replace
// icon…, which opens the library to pick another (one icon alone)
function IconSections({
  state,
  set,
  onReplace,
}: {
  state: InspectorState;
  set: Setter;
  onReplace: () => void;
}): ReactElement {
  const one = state.count === 1;

  return (
    <>
      <Head name={one ? (state.name ?? '') : `${String(state.count)} icons`} kind="Icon" />
      <ColourSection color={state.color} set={set} />
      {one && (
        <button type="button" className="inspector-group inspector-wide" onClick={onReplace}>
          Replace icon…
        </button>
      )}
    </>
  );
}

// A locked selection's section (docs/specs/lock.md): its name, "Locked", and Unlock
function LockedSection({
  state,
  onUnlock,
}: {
  state: ShownInspector;
  onUnlock: () => void;
}): ReactElement {
  const count = 'count' in state ? state.count : 1;
  const text = 'name' in state ? state.name : undefined;
  const name = text === undefined ? `${String(count)} objects` : text === '' ? 'No text' : text;

  return (
    <>
      <Head name={name} kind="Locked" />
      <div className="inspector-locked">
        <LockIcon />
        <span>Locked</span>
        <button type="button" onClick={onUnlock}>
          Unlock
        </button>
      </div>
    </>
  );
}

// The Order menu's entries, in the design's order, with their keys
const ORDER_ENTRIES: { command: StackCommand; label: string; keys: string }[] = [
  { command: 'front', label: 'Bring to front', keys: 'Ctrl+Shift+]' },
  { command: 'forward', label: 'Bring forward', keys: 'Ctrl+]' },
  { command: 'backward', label: 'Send backward', keys: 'Ctrl+[' },
  { command: 'back', label: 'Send to back', keys: 'Ctrl+Shift+[' },
];

// The Order menu (docs/specs/stacking-order.md): its four entries, those that would change
// nothing greyed
function OrderMenu({
  enabled,
  onChoose,
}: {
  enabled: Record<StackCommand, boolean>;
  onChoose: (command: StackCommand) => void;
}): ReactElement {
  return (
    <>
      {ORDER_ENTRIES.map(({ command, label, keys }) => (
        <button
          key={command}
          type="button"
          role="menuitem"
          className="inspector-menu-item"
          aria-disabled={enabled[command] ? undefined : true}
          onClick={() => {
            if (enabled[command]) {
              onChoose(command);
            }
          }}
        >
          <span>{label}</span>
          <kbd className="inspector-menu-key">{keys}</kbd>
        </button>
      ))}
    </>
  );
}

// What a press of the card sets
type Setter = (property: InspectorProperty, value: number | boolean) => () => void;

// The Colour section (docs/specs/diamond-and-colours.md): eight dots, a brick's border and text, an
// arrow's line, heads and label
function ColourSection({ color, set }: { color: Common<number>; set: Setter }): ReactElement {
  return (
    <Section title="Colour" label={named('Colour', color)}>
      <ButtonGroup
        label="Colours"
        kind="dots"
        buttons={COLORS.map((entry, index) => ({
          label: `Colour ${entry.name}`,
          color: entry.color,
          pressed: color === index,
          press: set('color', index),
        }))}
      />
    </Section>
  );
}

// The card's head: a name, the kind below
function Head({
  name,
  kind,
  untitled = false,
}: {
  name: string;
  kind: string;
  untitled?: boolean;
}): ReactElement {
  return (
    <div className="inspector-head">
      <div className="inspector-name">
        <h2 className={untitled ? 'inspector-untitled' : undefined} title={name}>
          {name}
        </h2>
        <span>{kind}</span>
      </div>
    </div>
  );
}

/** The routes, by value: their names and icons (docs/specs/arrow-heads-and-curves.md). */
const ROUTES = [
  { name: 'Elbow', value: ROUTE_ELBOW, icon: ElbowIcon },
  { name: 'Straight', value: ROUTE_STRAIGHT, icon: StraightIcon },
  { name: 'Curved', value: ROUTE_CURVED, icon: CurvedIcon },
] as const;

// The arrows' sections (docs/specs/arrows.md, Key functionality 10): Stroke (with the route) and
// Ends (each end's head picker, and the swap; docs/specs/arrow-heads-and-curves.md)
function ArrowSections({ state, set }: { state: ArrowInspectorState; set: Setter }): ReactElement {
  const noun = state.lines ? 'line' : 'arrow';
  const name =
    state.count === 1 ? (state.lines ? 'Line' : 'Arrow') : `${String(state.count)} ${noun}s`;
  // The head names the route: "Curved arrow", "Elbow line"…
  const routeName = state.route === 'mixed' ? undefined : ROUTES[state.route]?.name;
  const kind = routeName === undefined ? (state.lines ? 'Line' : 'Arrow') : `${routeName} ${noun}`;
  const choices = (
    label: string,
    value: Common<number | boolean>,
    property: InspectorProperty,
    options: { label: string; value: number | boolean }[],
  ): ReactElement => (
    <ButtonGroup
      label={named(label, value)}
      kind="segments"
      buttons={options.map((option) => ({
        label: option.label,
        text: option.label,
        pressed: value === option.value,
        press: set(property, option.value),
      }))}
    />
  );

  return (
    <>
      <Head name={name} kind={kind} />
      <ColourSection color={state.color} set={set} />
      <Section title="Stroke">
        {choices('Stroke width', state.width, 'arrowWidth', [
          { label: 'Thin', value: ARROW_THIN },
          { label: 'Thick', value: ARROW_THICK },
        ])}
        {choices('Stroke style', state.dashed, 'arrowDashed', [
          { label: 'Solid', value: false },
          { label: 'Dashed', value: true },
        ])}
        <ButtonGroup
          label={named('Route', state.route)}
          kind="segments"
          buttons={ROUTES.map((route) => ({
            label: route.name,
            icon: <route.icon />,
            pressed: state.route === route.value,
            press: set('route', route.value),
          }))}
        />
      </Section>
      <Section title="Ends">
        {/* Each end's row named before its buttons */}
        <div className="inspector-ends">
          <div className="inspector-labelled">
            <span aria-hidden="true">Start</span>
            <HeadPicker
              label="Start"
              value={state.start}
              onChoose={(head) => {
                set('startHead', head)();
              }}
            />
          </div>
          <div className="inspector-labelled">
            <span aria-hidden="true">End</span>
            <HeadPicker
              label="End"
              value={state.end}
              onChoose={(head) => {
                set('endHead', head)();
              }}
            />
          </div>
          <button
            type="button"
            className="inspector-swap"
            aria-label="Swap heads"
            title="Swap heads"
            onClick={set('swapHeads', true)}
          >
            ⇄
          </button>
        </div>
        {/* A free end hanging from the anchored one (docs/specs/free-anchors.md, item 3) */}
        {state.follows !== undefined &&
          choices('Follows its brick', state.follows, 'follows', [
            { label: 'Free', value: false },
            { label: 'Follows', value: true },
          ])}
        {/* A route shaped by hand given back to the router (docs/specs/arrow-shaping.md) */}
        {state.shaped && (
          <button type="button" className="inspector-wide" onClick={set('autoRoute', true)}>
            Auto route
          </button>
        )}
      </Section>
      {/* The labels' size (docs/specs/arrow-text.md, Key functionality 7) */}
      <Section title="Text">
        {choices(
          'Text size',
          state.textSize,
          'arrowTextSize',
          ['S', 'M', 'L', 'XL'].map((label, value) => ({ label, value })),
        )}
      </Section>
    </>
  );
}

/** The strokes' widths and kinds, by value (docs/specs/pencil.md). */
const STROKE_WIDTH_NAMES = ['Thin', 'Medium', 'Thick'];
const STROKE_KINDS = [
  { name: 'Pen', value: STROKE_PEN },
  { name: 'Highlighter', value: STROKE_HIGHLIGHTER },
];

// The Stroke section: the width and the kind of a stroke, or of the Pencil's next line
function StrokeSection({
  width,
  kind,
  set,
}: {
  width: Common<number>;
  kind: Common<number>;
  set: Setter;
}): ReactElement {
  return (
    <Section title="Stroke">
      <ButtonGroup
        label={named('Stroke width', width)}
        kind="segments"
        buttons={STROKE_WIDTH_NAMES.map((label, value) => ({
          label,
          text: label,
          pressed: width === value,
          press: set('strokeWidth', value),
        }))}
      />
      <ButtonGroup
        label={named('Stroke kind', kind)}
        kind="segments"
        buttons={STROKE_KINDS.map(({ name, value }) => ({
          label: name,
          text: name,
          pressed: kind === value,
          press: set('strokeKind', value),
        }))}
      />
    </Section>
  );
}

// The Pencil's card (docs/specs/pencil.md, Key functionality 4): the colour, width and kind its
// next line takes
function PencilSections({
  state,
  set,
}: {
  state: PencilInspectorState;
  set: Setter;
}): ReactElement {
  return (
    <>
      <div className="inspector-head">
        <div className="inspector-name">
          <h2>Pencil</h2>
          <span>Draw freely · V or Esc to stop</span>
        </div>
      </div>
      <ColourSection color={state.color} set={set} />
      <StrokeSection width={state.width} kind={state.strokeKind} set={set} />
    </>
  );
}

// The bricks' sections (docs/specs/inspector.md): the Shape row, Colour, Fill, Border, Text; a
// stroke's Colour and Stroke alone (docs/specs/pencil.md)
function BrickSections({ state, set }: { state: InspectorState; set: Setter }): ReactElement {
  if (state.strokes) {
    return (
      <>
        <Head
          name={state.count === 1 ? 'Stroke' : `${String(state.count)} strokes`}
          kind={
            state.strokeKind === 'mixed'
              ? 'Pen and highlighter'
              : state.strokeKind === STROKE_HIGHLIGHTER
                ? 'Highlighter'
                : 'Pen'
          }
        />
        <ColourSection color={state.color} set={set} />
        <StrokeSection width={state.strokeWidth} kind={state.strokeKind} set={set} />
      </>
    );
  }

  const name = state.name === undefined ? `${String(state.count)} bricks` : state.name || 'No text';
  // The shape they have, "Shapes" for a mix (docs/specs/ellipse.md, docs/specs/note.md)
  const kind =
    state.shape === 'mixed'
      ? 'Shapes'
      : state.shape === SHAPE_ELLIPSE
        ? 'Ellipse'
        : state.shape === SHAPE_DIAMOND
          ? 'Diamond'
          : state.shape === SHAPE_NOTE
            ? 'Note'
            : state.shape === SHAPE_TEXT
              ? 'Text'
              : state.shape === SHAPE_FRAME
                ? 'Frame'
                : state.shape === SHAPE_STROKE
                  ? 'Stroke'
                  : 'Rectangle';

  return (
    <>
      <Head name={name} kind={kind} untitled={state.name === ''} />

      {/* Turns rectangles, ellipses and diamonds into one another; a note, a free text and a
          frame keep their shape */}
      {!state.notes && !state.texts && !state.frames && (
        <ButtonGroup
          label={named('Shape', state.shape)}
          kind="segments"
          buttons={SHAPES.map((shape) => ({
            label: shape.name,
            icon: <shape.icon />,
            pressed: state.shape === shape.value,
            press: set('shape', shape.value),
          }))}
        />
      )}

      {state.rectangles && <OutlineRows outline={state.outline} set={set} />}

      <ColourSection color={state.color} set={set} />

      {!state.texts && <BoxSections state={state} set={set} />}

      {state.frames && state.portal === 0 && <LayoutSection layout={state.layout} set={set} />}

      {!state.frames && <AngleSection angle={state.angle} set={set} />}

      {/* A frame's text is its title, always on the left (docs/specs/frames.md) */}
      <Section title={state.frames ? 'Title' : 'Text'}>
        <ButtonGroup
          label={named('Text size', state.textSize)}
          kind="segments"
          buttons={BODY_SIZES.map((label, index) => ({
            label,
            text: label,
            pressed: state.textSize === index,
            press: set('textSize', index),
          }))}
        />
        <ButtonGroup
          label={named('Heading size', state.textSize)}
          kind="segments"
          buttons={HEADING_SIZES.map(({ text, label }, index) => ({
            label,
            text,
            pressed: state.textSize === BODY_SIZES.length + index,
            press: set('textSize', BODY_SIZES.length + index),
          }))}
        />
        {!state.frames && (
          <ButtonGroup
            label={named('Text alignment', state.align)}
            kind="segments"
            buttons={ALIGNS.map((align) => ({
              label: align.name,
              icon: <align.icon />,
              pressed: state.align === align.value,
              press: set('align', align.value),
            }))}
          />
        )}
        {/* The lines' styles (docs/specs/rich-text.md, item 5): every line of the bricks
            selected, or those under the caret of the text written */}
        {state.lineStyles && (
          <ButtonGroup
            label="Lines"
            kind="segments"
            keepFocus
            buttons={LINE_BUTTONS.map(({ style, text, property }) => ({
              label: `Line ${text.toLowerCase()}`,
              text,
              pressed: state.lineStyles?.[style] ?? false,
              press: set(property, true),
            }))}
          />
        )}
      </Section>
    </>
  );
}

// The Lines row's buttons, a style each (docs/specs/rich-text.md, item 5)
const LINE_BUTTONS: { style: LineStyle; text: string; property: InspectorProperty }[] = [
  { style: 'title', text: 'Title', property: 'lineTitle' },
  { style: 'bold', text: 'Bold', property: 'lineBold' },
  { style: 'italic', text: 'Italic', property: 'lineItalic' },
  { style: 'mono', text: 'Mono', property: 'lineMono' },
  { style: 'bullet', text: 'Bullet', property: 'lineBullet' },
];

/** A rectangle's corners, slants and points, by their index in the look (docs/specs/shape-settings.md). */
const LOOK_CORNERS = ['Default', 'Square', 'Large', 'Pill'];
// From the left lean to the right, the slant's index in SLANTS (0, +15, +30, -15, -30 %)
const LOOK_SLANTS = [
  { text: '−30', value: 4 },
  { text: '−15', value: 3 },
  { text: '0', value: 0 },
  { text: '15', value: 1 },
  { text: '30', value: 2 },
];
const LOOK_POINTS = ['0', '15', '25', '50'];
const LOOK_OPACITIES = ['100', '75', '50', '25'];

// A row of segments under its title
function Titled({ title, children }: { title: string; children: ReactNode }): ReactElement {
  return (
    <div className="inspector-titled">
      <span>{title}</span>
      {children}
    </div>
  );
}

// A rectangle's Outline section (docs/specs/shape-settings.md, item 8), under the Shape row: the
// presets, then the corners, the slant and the points. Rectangles whose outlines differ show no
// setting pressed
function OutlineRows({ outline, set }: { outline: Common<number>; set: Setter }): ReactElement {
  const shown = outline === 'mixed' ? undefined : unpackLook(outline);

  return (
    <Section title="Outline" label={named('Outline', outline)}>
      <ButtonGroup
        label="Shape presets"
        kind="chips"
        buttons={LOOK_PRESETS.map(({ name, look }, index) => ({
          label: name,
          text: name,
          // The Dot preset is Terminal's outline at a size: never shown pressed
          pressed: index < LOOK_PRESETS.length - 1 && outline === packLook(look),
          press: set('lookPreset', index),
        }))}
      />
      <Titled title="Corners">
        <ButtonGroup
          label="Corners"
          kind="segments"
          buttons={LOOK_CORNERS.map((name, value) => ({
            label: `Corners ${name}`,
            text: name,
            pressed: shown?.corners === value,
            press: set('lookCorners', value),
          }))}
        />
      </Titled>
      <Titled title="Slant %">
        <ButtonGroup
          label="Slant"
          kind="segments"
          buttons={LOOK_SLANTS.map(({ text, value }) => ({
            label: `Slant ${text} %`,
            text,
            pressed: shown?.slant === value,
            press: set('lookSlant', value),
          }))}
        />
      </Titled>
      <Titled title="Points %">
        <ButtonGroup
          label="Points"
          kind="segments"
          buttons={LOOK_POINTS.map((text, value) => ({
            label: `Points ${text} %`,
            text,
            pressed: shown?.points === value,
            press: set('lookPoints', value),
          }))}
        />
      </Titled>
    </Section>
  );
}

/** A layout's modes and its children's alignments, by value (docs/specs/container-layout.md). */
const LAYOUT_MODES = [
  { name: 'None', value: LAYOUT_NONE },
  { name: 'Column', value: LAYOUT_COLUMN },
  { name: 'Row', value: LAYOUT_ROW },
  { name: 'Grid', value: LAYOUT_GRID },
  // The graph modes (docs/specs/auto-layout.md, item 14)
  { name: 'Tree', value: LAYOUT_TREE },
  { name: 'Layers', value: LAYOUT_LAYERS },
  { name: 'Radial', value: LAYOUT_RADIAL },
];
const LAYOUT_DIRECTIONS = [
  { name: 'Down', value: DIRECTION_DOWN },
  { name: 'Right', value: DIRECTION_RIGHT },
];
const LAYOUT_CHILDREN = ['Fill', 'Start', 'Middle', 'End'];
const LAYOUT_COLUMN_COUNTS = Array.from(
  { length: MAX_LAYOUT_COLUMNS - MIN_LAYOUT_COLUMNS + 1 },
  (_, i) => MIN_LAYOUT_COLUMNS + i,
);

// The Layout section (docs/specs/container-layout.md, item 9): the mode; with one, the gap, the
// padding, a grid's columns and the children's alignment across the layout. Frames whose layouts
// differ show no setting pressed. A graph mode (docs/specs/auto-layout.md, item 14) shows its own
// gaps and, for Tree and Layers, its direction; its children are never stretched
function LayoutSection({ layout, set }: { layout: Common<number>; set: Setter }): ReactElement {
  const shown = layout === 'mixed' ? undefined : unpackLayout(layout);
  const mode = shown?.mode;
  const graph = mode !== undefined && isGraphMode(mode);
  const gaps: readonly number[] = graph ? GRAPH_GAPS : LAYOUT_GAPS;

  return (
    <Section title="Layout" label={named('Layout', layout)}>
      <ButtonGroup
        label="Layout mode"
        kind="segments"
        buttons={LAYOUT_MODES.map(({ name, value }) => ({
          label: name,
          text: name,
          pressed: mode === value,
          press: set('layoutMode', value),
        }))}
      />
      {mode !== undefined && mode !== LAYOUT_NONE && shown && (
        <>
          <ButtonGroup
            label="Gap"
            kind="segments"
            buttons={gaps.map((gap, index) => ({
              label: `Gap ${String(gap)}`,
              text: String(gap),
              pressed: shown.gap === index,
              press: set('layoutGap', index),
            }))}
          />
          <ButtonGroup
            label="Padding"
            kind="segments"
            buttons={LAYOUT_PADDINGS.map((padding, index) => ({
              label: `Padding ${String(padding)}`,
              text: String(padding),
              pressed: shown.padding === index,
              press: set('layoutPadding', index),
            }))}
          />
          {mode === LAYOUT_GRID && (
            <label className="inspector-columns">
              <span>Columns</span>
              <select
                aria-label="Columns"
                value={shown.columns}
                onChange={(event) => {
                  set('layoutColumns', Number(event.target.value))();
                }}
                onKeyDown={(event) => {
                  event.stopPropagation();
                }}
              >
                {LAYOUT_COLUMN_COUNTS.map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(mode === LAYOUT_TREE || mode === LAYOUT_LAYERS) && (
            <ButtonGroup
              label="Direction"
              kind="segments"
              buttons={LAYOUT_DIRECTIONS.map(({ name, value }) => ({
                label: `Direction ${name}`,
                text: name,
                pressed: shown.direction === value,
                press: set('layoutDirection', value),
              }))}
            />
          )}
          {!graph && (
            <ButtonGroup
              label="Children"
              kind="segments"
              buttons={LAYOUT_CHILDREN.map((name, value) => ({
                label: `Children ${name}`,
                text: name,
                pressed: shown.children === value,
                press: set('layoutChildren', value),
              }))}
            />
          )}
        </>
      )}
    </Section>
  );
}

// The Angle row (docs/specs/rotation.md, Key functionality 5): a field in degrees, set on Enter or
// when it loses the keyboard (0 straightens), and two buttons that turn the selection a quarter
// left or right
function AngleSection({ angle, set }: { angle: Common<number>; set: Setter }): ReactElement {
  const shown = angle === 'mixed' ? '' : String(Math.round(angle * 360) % 360);
  const commit = (input: HTMLInputElement): void => {
    const degrees = Number.parseFloat(input.value);

    if (Number.isFinite(degrees) && input.value.trim() !== shown) {
      set('angle', (((degrees % 360) + 360) % 360) / 360)();
    } else {
      input.value = shown;
    }
  };

  return (
    <Section title="Angle" label={named('Angle', angle)}>
      <div className="inspector-angle">
        <input
          // A new angle from elsewhere (the handle, undo) shows at once
          key={shown}
          type="text"
          inputMode="decimal"
          aria-label="Angle in degrees"
          defaultValue={shown}
          placeholder={angle === 'mixed' ? 'Mixed' : '0'}
          onKeyDown={(event) => {
            event.stopPropagation();

            if (event.key === 'Enter') {
              commit(event.currentTarget);
            } else if (event.key === 'Escape') {
              event.currentTarget.value = shown;
              event.currentTarget.blur();
            }
          }}
          onBlur={(event) => {
            commit(event.currentTarget);
          }}
        />
        <span aria-hidden="true">°</span>
        <div className="inspector-segments">
          <button
            type="button"
            aria-label="Turn 90° left"
            title="Turn 90° left"
            onClick={set('turnBy', -0.25)}
          >
            ↺ 90°
          </button>
          <button
            type="button"
            aria-label="Turn 90° right"
            title="Turn 90° right"
            onClick={set('turnBy', 0.25)}
          >
            ↻ 90°
          </button>
        </div>
      </div>
    </Section>
  );
}

// A box's sections, which a free text has not: Fill and Border
function BoxSections({ state, set }: { state: InspectorState; set: Setter }): ReactElement {
  return (
    <>
      <Section title="Fill" label={named('Fill', state.fill)}>
        <ButtonGroup
          label="Fill colors"
          kind="swatches"
          buttons={FILLS.map((fill, index) => ({
            label: `Fill ${fill.name}`,
            color: fill.color,
            border: fill.border,
            pressed: state.fill === index,
            press: set('fill', index),
          }))}
        />
      </Section>

      {/* The fill's opacity (docs/specs/shape-settings.md, item 4), on the shapes that take it */}
      {state.opacity !== undefined && (
        <Section title="Opacity" label={named('Opacity', state.opacity)}>
          <ButtonGroup
            label="Fill opacity"
            kind="segments"
            buttons={LOOK_OPACITIES.map((text, value) => ({
              label: `Opacity ${text} %`,
              text: `${text} %`,
              pressed: state.opacity === value,
              press: set('lookOpacity', value),
            }))}
          />
        </Section>
      )}

      <Section title="Border">
        <ButtonGroup
          label={named('Border width', state.border)}
          kind="segments"
          buttons={[
            { label: 'None', value: BORDER_NONE },
            { label: 'Thin', value: BORDER_THIN },
            { label: 'Medium', value: undefined },
            { label: 'Thick', value: BORDER_THICK },
          ].map(({ label, value }) => ({
            label,
            text: label,
            pressed: value !== undefined && state.border === value,
            press: value === undefined ? undefined : set('border', value),
          }))}
        />
        <ButtonGroup
          label={named('Border style', state.dashed)}
          kind="segments"
          buttons={[
            { label: 'Solid', value: false },
            { label: 'Dashed', value: true },
            { label: 'Dotted', value: undefined },
          ].map(({ label, value }) => ({
            label,
            text: label,
            pressed: value !== undefined && state.dashed === value,
            press: value === undefined ? undefined : set('dashed', value),
          }))}
        />
      </Section>
    </>
  );
}

/**
 * selectionTab
 *
 * Args:    state: what the selection has, as the inspector shows it
 * Returns: the name of the ribbon's tab that shows it (docs/specs/notebook.md, Key functionality
 * 7): Pen while the Pencil is held, Arrow or Line, Picture, Icon, Stroke, Frame, Text, Note, Group,
 * else Shape
 */
export function selectionTab(state: ShownInspector): string {
  if ('kind' in state) {
    return state.kind === 'pencil' ? 'Pen' : state.lines ? 'Line' : 'Arrow';
  }

  if (state.grouping === 'ungroup') {
    return 'Group';
  }

  return state.images
    ? 'Picture'
    : state.icons
      ? 'Icon'
      : state.strokes
        ? 'Stroke'
        : state.frames
          ? 'Frame'
          : state.texts
            ? 'Text'
            : state.notes
              ? 'Note'
              : 'Shape';
}
