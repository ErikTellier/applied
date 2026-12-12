// The inspector, drawn as the ribbon's selection tab (docs/specs/inspector.md; docs/specs/notebook.md;
// docs/specs/selection-tab.md): four places on the line, the same for every kind of selection so
// a setting is found where it was, then Arrange in the ribbon's pinned slot, never wrapped. Its
// own place holds what only this kind has (a shape's Shape row, an arrow's ends and route, a
// picture's Original proportions); the look its colours and outline, the first five of a palette
// open and all of them in a drop-down; the text its size and alignment, or "No text"; More, one
// panel, the rare settings (opacity, outline, angle, headings, the lines' styles). A value is
// pressed only when every brick has it, the group saying "(mixed)" otherwise; the controls the
// bricks cannot store yet are shown disabled. Each group of buttons is one Tab stop, the arrows
// moving within it (a roving tab index); Escape gives the keyboard back to the board.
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
import { createPortal } from 'react-dom';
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
  SHAPE_RECTANGLE,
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
  SlidersIcon,
} from './icons.js';
import { CurvedIcon, ElbowIcon, HeadPicker, StraightIcon } from './head-picker.js';
import { SOON } from './ribbon/commands.js';
import { PinnedSlot } from './ribbon/pinned.js';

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
  border?: string | undefined;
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

// A drop-down of the line: a button with its title (or a face in its place, a palette's colour
// chosen beyond those shown); pressed, its panel with its controls
function Section({
  title,
  label = title,
  face,
  chosen = false,
  wide = false,
  children,
}: {
  title: string;
  label?: string;
  /** What the button shows in place of its title; null for its chevron alone. */
  face?: ReactNode;
  /** Whether the value is one of the panel's, the button then marked. */
  chosen?: boolean;
  /** A wider panel, More's. */
  wide?: boolean;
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
        className={`ribbon-button ribbon-labelled ribbon-drop${chosen ? ' inspector-drop-chosen' : ''}`}
        aria-label={label}
        title={label}
        aria-haspopup="true"
        aria-expanded={shown}
        onClick={() => {
          setOpen(shown ? undefined : title);
        }}
      >
        {face === undefined ? <span>{title}</span> : face}
        <ChevronIcon />
      </button>
      {shown && (
        <Panel
          anchor={button}
          label={label}
          className={wide ? 'inspector-panel inspector-panel-wide' : 'inspector-panel'}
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
 *   - onLock: Lock or Unlock pressed (docs/specs/lock.md)
 *   - onOriginalProportions: a picture's "Original proportions" pressed (docs/specs/images.md)
 *   - onReplaceIcon: an icon's "Replace icon…" pressed (docs/specs/icon-library.md)
 *   - onPortal: Open page pressed (docs/specs/notebook.md, item 6)
 *   - onDone: Escape pressed, the keyboard to give back to the board
 *
 * Returns: the selection's tab: its four places on the line, Arrange in the ribbon's pinned slot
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
  // A locked selection (docs/specs/lock.md): Locked and Unlock in place of its settings
  const locked = 'locked' in state && state.locked === true;
  const set = (property: InspectorProperty, value: number | boolean) => () => {
    onEdit(property, value);
  };
  const [open, setOpen] = useState<string | undefined>(undefined);
  // The Pencil's settings act on its next line, not on a selection: nothing to arrange
  const pencil = 'kind' in state && state.kind === 'pencil';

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
        {locked ? (
          <Place place="own">
            <div className="inspector-locked">
              <LockIcon />
              <span>Locked</span>
              <button type="button" onClick={onLock}>
                Unlock
              </button>
            </div>
          </Place>
        ) : 'kind' in state ? (
          state.kind === 'arrows' ? (
            <ArrowPlaces state={state} set={set} />
          ) : (
            <StrokePlaces
              color={state.color}
              width={state.width}
              kind={state.strokeKind}
              set={set}
            />
          )
        ) : state.images ? (
          <ImagePlaces state={state} set={set} onOriginal={onOriginalProportions} />
        ) : state.icons ? (
          <>
            <Place place="own">
              {state.count === 1 && (
                <button type="button" className="inspector-group" onClick={onReplaceIcon}>
                  Replace icon…
                </button>
              )}
            </Place>
            <Place place="look">
              <Palette title="Colour" value={state.color} set={set} />
            </Place>
            <Place place="text">
              <NoText />
            </Place>
          </>
        ) : state.strokes ? (
          <StrokePlaces
            color={state.color}
            width={state.strokeWidth}
            kind={state.strokeKind}
            set={set}
          />
        ) : (
          <BrickPlaces state={state} set={set} onPortal={onPortal} />
        )}
        {!pencil && (
          <Arrange
            state={state}
            locked={locked}
            onDuplicate={onDuplicate}
            onDelete={onDelete}
            onOrder={onOrder}
            orderable={orderable}
            onGroup={onGroup}
            onLock={onLock}
          />
        )}
      </aside>
    </OpenPanel.Provider>
  );
}

// One of the line's four places (docs/specs/selection-tab.md, Key functionality 1): its own, the
// look, the text, More; each as wide for every kind, so a place starts where it did whatever is
// selected
function Place({
  place,
  children,
}: {
  place: 'own' | 'look' | 'text' | 'more';
  children?: ReactNode;
}): ReactElement {
  return <div className={`inspector-place inspector-place-${place}`}>{children}</div>;
}

// Controls open on the line under one name, the name a group's ("Fill", "Border") as a section's
// was, so a test or a reader of the page finds them by it
function Inline({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div role="group" aria-label={label} className="inspector-inline">
      {children}
    </div>
  );
}

// The Text place of a kind without text: a greyed word holding its place, so nothing slides
function NoText(): ReactElement {
  return <span className="inspector-none">No text</span>;
}

// A setting of the More panel: its title, then its controls, under a name of its own when given
// (a single row of choices is named by itself)
function MoreGroup({
  title,
  label,
  children,
}: {
  title: string;
  label?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <div
      role={label === undefined ? undefined : 'group'}
      aria-label={label}
      className="inspector-more-group"
    >
      <h4>{title}</h4>
      {children}
    </div>
  );
}

// The More place: one drop-down whose panel holds the rare settings
function More({ children }: { children: ReactNode }): ReactElement {
  return (
    <Place place="more">
      <Section title="More" label="More settings" face={<SlidersIcon />} wide>
        {children}
      </Section>
    </Place>
  );
}

/** How many colours of a palette show on the line, the others in its drop-down. */
const ON_LINE = 5;

// A palette on the line (docs/specs/selection-tab.md, item 3): its first five colours, then a
// drop-down with all of them; a colour chosen there shows in the drop-down's face
function Palette({
  title,
  value,
  set,
}: {
  title: 'Fill' | 'Colour';
  value: Common<number>;
  set: Setter;
}): ReactElement {
  const fill = title === 'Fill';
  const entries = fill
    ? FILLS.map(({ name, color, border }) => ({ label: `Fill ${name}`, color, border }))
    : COLORS.map(({ name, color }) => ({ label: `Colour ${name}`, color, border: undefined }));
  const buttons = entries.map(({ label, color, border }, index) => ({
    label,
    color,
    border,
    pressed: value === index,
    press: set(fill ? 'fill' : 'color', index),
  }));
  const beyond = value !== 'mixed' && value >= ON_LINE ? entries[value] : undefined;
  const group = fill ? 'Fill colors' : 'Colours';
  const kind = fill ? 'swatches' : 'dots';

  return (
    <Inline label={named(title, value)}>
      <ButtonGroup label={group} kind={kind} buttons={buttons.slice(0, ON_LINE)} />
      <Section
        title={fill ? 'All fills' : 'All colours'}
        face={
          beyond === undefined ? null : (
            <span
              className={fill ? 'inspector-face inspector-face-fill' : 'inspector-face'}
              style={{ background: beyond.color, borderColor: beyond.border }}
            />
          )
        }
        chosen={beyond !== undefined}
      >
        <ButtonGroup label={group} kind={kind} buttons={buttons} />
      </Section>
    </Inline>
  );
}

// Choices named by words, a segmented row
function Choices<T extends number | boolean>({
  label,
  value,
  property,
  options,
  set,
}: {
  label: string;
  value: Common<T>;
  property: InspectorProperty;
  options: readonly { label: string; text?: string; value: T | undefined }[];
  set: Setter;
}): ReactElement {
  return (
    <ButtonGroup
      label={named(label, value)}
      kind="segments"
      buttons={options.map((option) => ({
        label: option.label,
        text: option.text ?? option.label,
        pressed: option.value !== undefined && value === option.value,
        press: option.value === undefined ? undefined : set(property, option.value),
      }))}
    />
  );
}

/** A box's border widths on the line (the Medium width is not there yet: docs/specs/inspector.md). */
const BORDER_WIDTHS = [
  { label: 'None', value: BORDER_NONE },
  { label: 'Thin', value: BORDER_THIN },
  { label: 'Thick', value: BORDER_THICK },
];

/** A box's border styles, in More (Dotted to come, shown disabled). */
const BORDER_STYLES = [
  { label: 'Solid', value: false },
  { label: 'Dashed', value: true },
  { label: 'Dotted', value: undefined },
];

// The bricks' places (docs/specs/selection-tab.md, item 2): a shape's, a note's, a free text's, a
// frame's, or what several share. A free text has no box: its colour is its look
function BrickPlaces({
  state,
  set,
  onPortal,
}: {
  state: InspectorState;
  set: Setter;
  onPortal: (action: PortalAction) => void;
}): ReactElement {
  const boxed = !state.texts;

  return (
    <>
      <Place place="own">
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
        {state.frames && state.portal === 0 && <LayoutSection layout={state.layout} set={set} />}
        {/* A page card alone opens its page (docs/specs/notebook.md, item 6) */}
        {state.portal > 0 && (
          <button
            type="button"
            className="inspector-group"
            onClick={() => {
              onPortal('open');
            }}
          >
            Open page
          </button>
        )}
      </Place>

      <Place place="look">
        {boxed ? (
          <>
            <Palette title="Fill" value={state.fill} set={set} />
            <Inline label="Border">
              <Choices
                label="Border width"
                value={state.border}
                property="border"
                options={BORDER_WIDTHS}
                set={set}
              />
            </Inline>
          </>
        ) : (
          <Palette title="Colour" value={state.color} set={set} />
        )}
      </Place>

      <Place place="text">
        {/* A frame's text is its title, always on the left (docs/specs/frames.md) */}
        <Inline label={state.frames ? 'Title' : 'Text'}>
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
        </Inline>
      </Place>

      <More>
        {/* The fill's opacity (docs/specs/shape-settings.md, item 4), on the shapes that take it */}
        {state.opacity !== undefined && (
          <MoreGroup title="Opacity" label={named('Opacity', state.opacity)}>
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
          </MoreGroup>
        )}
        {state.rectangles && (
          <MoreGroup title="Outline" label={named('Outline', state.outline)}>
            <OutlineBody outline={state.outline} set={set} />
          </MoreGroup>
        )}
        {boxed && (
          <MoreGroup title="Border style">
            <Choices
              label="Border style"
              value={state.dashed}
              property="dashed"
              options={BORDER_STYLES}
              set={set}
            />
          </MoreGroup>
        )}
        {!state.frames && (
          <MoreGroup title="Angle" label={named('Angle', state.angle)}>
            <AngleBody angle={state.angle} set={set} />
          </MoreGroup>
        )}
        {/* A box's text colour: Home's swatches set it too (docs/specs/ribbon-tools.md) */}
        {boxed && (
          <MoreGroup title="Text colour" label={named('Colour', state.color)}>
            <ButtonGroup
              label="Colours"
              kind="dots"
              buttons={COLORS.map((entry, index) => ({
                label: `Colour ${entry.name}`,
                color: entry.color,
                pressed: state.color === index,
                press: set('color', index),
              }))}
            />
          </MoreGroup>
        )}
        <MoreGroup title="Headings" label="Headings">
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
        </MoreGroup>
        {/* The lines' styles (docs/specs/rich-text.md, item 5): every line of the bricks
            selected, or those under the caret of the text written; Home has the daily ones */}
        {state.lineStyles && (
          <MoreGroup title="Lines">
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
          </MoreGroup>
        )}
      </More>
    </>
  );
}

// The Lines' buttons, a style each (docs/specs/rich-text.md, item 5)
const LINE_BUTTONS: { style: LineStyle; text: string; property: InspectorProperty }[] = [
  { style: 'title', text: 'Title', property: 'lineTitle' },
  { style: 'bold', text: 'Bold', property: 'lineBold' },
  { style: 'italic', text: 'Italic', property: 'lineItalic' },
  { style: 'mono', text: 'Mono', property: 'lineMono' },
  { style: 'bullet', text: 'Bullet', property: 'lineBullet' },
];

/** The routes, by value: their names and icons (docs/specs/arrow-heads-and-curves.md). */
const ROUTES = [
  { name: 'Elbow', value: ROUTE_ELBOW, icon: ElbowIcon },
  { name: 'Straight', value: ROUTE_STRAIGHT, icon: StraightIcon },
  { name: 'Curved', value: ROUTE_CURVED, icon: CurvedIcon },
] as const;

// The arrows' places (docs/specs/arrows.md, docs/specs/arrow-heads-and-curves.md): their ends and
// route, their colour and width, their labels' size; dashes, Follows and Auto route in More
function ArrowPlaces({ state, set }: { state: ArrowInspectorState; set: Setter }): ReactElement {
  return (
    <>
      <Place place="own">
        <Inline label="Ends">
          <HeadPicker
            label="Start"
            value={state.start}
            onChoose={(head) => {
              set('startHead', head)();
            }}
          />
          <button
            type="button"
            className="inspector-swap"
            aria-label="Swap heads"
            title="Swap heads"
            onClick={set('swapHeads', true)}
          >
            ⇄
          </button>
          <HeadPicker
            label="End"
            value={state.end}
            onChoose={(head) => {
              set('endHead', head)();
            }}
          />
        </Inline>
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
      </Place>

      <Place place="look">
        <Palette title="Colour" value={state.color} set={set} />
        <Inline label="Stroke">
          <Choices
            label="Stroke width"
            value={state.width}
            property="arrowWidth"
            options={[
              { label: 'Thin', value: ARROW_THIN },
              { label: 'Thick', value: ARROW_THICK },
            ]}
            set={set}
          />
        </Inline>
      </Place>

      <Place place="text">
        {/* The labels' size (docs/specs/arrow-text.md, Key functionality 7) */}
        <Inline label="Text">
          <Choices
            label="Text size"
            value={state.textSize}
            property="arrowTextSize"
            options={BODY_SIZES.map((label, value) => ({ label, value }))}
            set={set}
          />
        </Inline>
      </Place>

      <More>
        <MoreGroup title="Stroke style">
          <Choices
            label="Stroke style"
            value={state.dashed}
            property="arrowDashed"
            options={[
              { label: 'Solid', value: false },
              { label: 'Dashed', value: true },
            ]}
            set={set}
          />
        </MoreGroup>
        {/* A free end hanging from the anchored one (docs/specs/free-anchors.md, item 3) */}
        {state.follows !== undefined && (
          <MoreGroup title="Free end">
            <Choices
              label="Follows its brick"
              value={state.follows}
              property="follows"
              options={[
                { label: 'Free', value: false },
                { label: 'Follows', value: true },
              ]}
              set={set}
            />
          </MoreGroup>
        )}
        {/* A route shaped by hand given back to the router (docs/specs/arrow-shaping.md) */}
        {state.shaped && (
          <MoreGroup title="Route">
            <button type="button" className="inspector-wide" onClick={set('autoRoute', true)}>
              Auto route
            </button>
          </MoreGroup>
        )}
      </More>
    </>
  );
}

/** The strokes' widths and kinds, by value (docs/specs/pencil.md). */
const STROKE_WIDTH_NAMES = ['Thin', 'Medium', 'Thick'];
const STROKE_KINDS = [
  { label: 'Pen', value: STROKE_PEN },
  { label: 'Highlighter', value: STROKE_HIGHLIGHTER },
];

// The strokes' places, and the Pencil's for its next line (docs/specs/pencil.md): pen or
// highlighter, the colour and the width; no text
function StrokePlaces({
  color,
  width,
  kind,
  set,
}: {
  color: Common<number>;
  width: Common<number>;
  kind: Common<number>;
  set: Setter;
}): ReactElement {
  return (
    <>
      <Place place="own">
        <Choices
          label="Stroke kind"
          value={kind}
          property="strokeKind"
          options={STROKE_KINDS}
          set={set}
        />
      </Place>
      <Place place="look">
        <Palette title="Colour" value={color} set={set} />
        <Inline label="Stroke">
          <Choices
            label="Stroke width"
            value={width}
            property="strokeWidth"
            options={STROKE_WIDTH_NAMES.map((label, value) => ({ label, value }))}
            set={set}
          />
        </Inline>
      </Place>
      <Place place="text">
        <NoText />
      </Place>
    </>
  );
}

// The pictures' places (docs/specs/images.md): Original proportions and the download of one, its
// name and size in its tooltip; the border, its colour once there is one; the angle in More
function ImagePlaces({
  state,
  set,
  onOriginal,
}: {
  state: InspectorState;
  set: Setter;
  onOriginal: () => void;
}): ReactElement {
  const info = useImageInfo(state.image);
  const about = info
    ? `${info.name} · ${pixels(info.width)} × ${pixels(info.height)} px: original proportions`
    : 'Original proportions';

  return (
    <>
      <Place place="own">
        <button
          type="button"
          className="inspector-group"
          title={about}
          aria-label="Original proportions"
          onClick={onOriginal}
        >
          Original proportions
        </button>
        {state.image !== undefined && (
          <IconButton
            label="Download the image"
            icon={<DownloadIcon />}
            press={download(state.image)}
          />
        )}
      </Place>
      <Place place="look">
        <Inline label="Border">
          <Choices
            label="Border width"
            value={state.border}
            property="border"
            options={BORDER_WIDTHS}
            set={set}
          />
        </Inline>
        {state.bordered && <Palette title="Colour" value={state.color} set={set} />}
      </Place>
      <Place place="text">
        <NoText />
      </Place>
      <More>
        <MoreGroup title="Angle" label={named('Angle', state.angle)}>
          <AngleBody angle={state.angle} set={set} />
        </MoreGroup>
      </More>
    </>
  );
}

// Arrange (docs/specs/selection-tab.md, item 1): Duplicate, Order, Group or Ungroup, Lock,
// Delete, the same for every kind, drawn in the ribbon's pinned slot so it never wraps
function Arrange({
  state,
  locked,
  onDuplicate,
  onDelete,
  onOrder,
  orderable,
  onGroup,
  onLock,
}: {
  state: ShownInspector;
  locked: boolean;
  onDuplicate: () => void;
  onDelete: () => void;
  onOrder: (command: StackCommand) => void;
  orderable: () => Record<StackCommand, boolean>;
  onGroup: (action: 'group' | 'ungroup') => void;
  onLock: () => void;
}): ReactElement {
  const slot = useContext(PinnedSlot);
  const grouping = 'grouping' in state ? state.grouping : undefined;
  const summary = 'groupSummary' in state ? state.groupSummary : undefined;
  // The Order menu's entries while it is open, which would change something
  const [ordering, setOrdering] = useState<Record<StackCommand, boolean> | undefined>(undefined);
  const [orderButton, setOrderButton] = useState<HTMLButtonElement | null>(null);

  const content = (
    <div role="group" aria-label="Arrange" className="inspector-actions">
      {/* A group (docs/specs/groups.md): Group, or Ungroup with what it holds in its tooltip */}
      {grouping && (
        <button
          type="button"
          className="inspector-group"
          title={
            grouping === 'group'
              ? 'Group (Ctrl+G)'
              : `Ungroup (Ctrl+Shift+G)${summary ? `: ${summary}` : ''}`
          }
          onClick={() => {
            onGroup(grouping);
          }}
        >
          {grouping === 'group' ? 'Group' : 'Ungroup'}
        </button>
      )}
      <IconButton label="Duplicate (Ctrl+D)" icon={<DuplicateIcon />} press={onDuplicate} />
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
    </div>
  );

  return slot ? createPortal(content, slot) : content;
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

// A count of pixels, its thousands apart: "1 200"
const pixels = (count: number): string => String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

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

// A rectangle's outline (docs/specs/shape-settings.md, item 8), in More: the presets, then the
// corners, the slant and the points. Rectangles whose outlines differ show no setting pressed
function OutlineBody({ outline, set }: { outline: Common<number>; set: Setter }): ReactElement {
  const shown = outline === 'mixed' ? undefined : unpackLook(outline);

  return (
    <>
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
    </>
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

// The angle (docs/specs/rotation.md, Key functionality 5), in More: a field in degrees, set on Enter or
// when it loses the keyboard (0 straightens), and two buttons that turn the selection a quarter
// left or right
function AngleBody({ angle, set }: { angle: Common<number>; set: Setter }): ReactElement {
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
