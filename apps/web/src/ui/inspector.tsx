// The inspector, drawn as the ribbon's selection tab (docs/specs/inspector.md; docs/specs/notebook.md;
// docs/specs/selection-tab.md, revision 2): its places on the line, each as wide as its content,
// then Arrange in the ribbon's pinned slot, never wrapped. Its own place holds what only this kind
// has (a shape's Shape row, an arrow's ends and route, a picture's Original proportions); the look
// its colours and border, the first five of a palette open and all of them in a drop-down; the
// text its size and alignment; then the extras (outline, angle, opacity, border style, the text's
// colour, headings, the lines' styles), the first to go behind the ribbon's "…" on a narrow
// window. A value is pressed only when every brick has it, the group saying "(mixed)" otherwise;
// the controls the bricks cannot store yet are shown disabled. Each group of buttons is one Tab
// stop, the arrows moving within it (a roving tab index); Escape gives the keyboard back to the
// board.
//
// The same places draw in the whiteboard shell's inspector panel (docs/specs/whiteboard-shell.md,
// item 5) with `layout="panel"`: one under the other, each setting a row of its caption and its
// controls (or a block, its caption above, for a palette or an outline), every drop-down open in
// place but the long ones (the text's colour, a frame's layout). The groups and buttons keep the
// names they have on the line, so a reader of the page, or a test, finds them by the same names.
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
  BORDER_HALVES,
  BORDER_NONE,
  BORDER_THICK,
  BORDER_THIN,
  MAX_BORDER_HALVES,
  MAX_TEXT_PX,
  MIN_TEXT_PX,
  TEXT_SIZES,
  BRICK_COLORS,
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
import { DOT_FORM, SHAPE_FORMS, type InspectorProperty } from '../board/inspector-edits.js';
import type { LineStyle } from '../board/rich-edits.js';
import {
  FIGURE_NONE,
  figureRounds,
  MAX_POINTS,
  MAX_SLANT,
  PILL_RADIUS,
} from '@applied/contracts/look';
import type { StackCommand } from '../board/stacking.js';
import type { AlignEdge, DistributeAxis } from '../board/align.js';
import {
  AlignBottomsIcon,
  AlignCentresIcon,
  AlignLeftEdgesIcon,
  AlignMiddlesIcon,
  AlignRightEdgesIcon,
  AlignTopsIcon,
  DistributeAcrossIcon,
  DistributeDownIcon,
} from './shell/selection-icons.js';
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
  AlignEndIcon,
  AlignMiddleIcon,
  AlignStartIcon,
  AlignStretchIcon,
  AngleIcon,
  BoldIcon,
  BulletsIcon,
  DeleteIcon,
  HeadingIcon,
  ItalicIcon,
  LayoutColumnIcon,
  FormArrowIcon,
  FormCalloutIcon,
  FormCloudIcon,
  FormCrossIcon,
  FormCylinderIcon,
  FormDiamondIcon,
  FormDocumentIcon,
  FormDotIcon,
  FormEllipseIcon,
  FormInputIcon,
  FormPreparationIcon,
  FormRectangleIcon,
  FormStarIcon,
  FormTerminalIcon,
  FormTriangleIcon,
  LayoutFreeIcon,
  LayoutGridIcon,
  LayoutLayersIcon,
  LayoutRadialIcon,
  LayoutRowIcon,
  LayoutTreeIcon,
  MarginIcon,
  MonoIcon,
  OpacityIcon,
  SpacingIcon,
  TextColourIcon,
  TitleIcon,
  DownloadIcon,
  MoveToIcon,
  LockIcon,
  ChevronIcon,
  OrderIcon,
} from './icons.js';
import { CurvedIcon, ElbowIcon, HeadPicker, StraightIcon } from './head-picker.js';
import { SOON } from './shell/commands.js';
import { PinnedSlot } from './ribbon/pinned.js';
import { CustomColours } from './colour-picker.js';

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
export const BODY_SIZES = ['S', 'M', 'L', 'XL'];
const HEADING_SIZES = [
  { text: 'H3', label: 'Heading 3' },
  { text: 'H2', label: 'Heading 2' },
  { text: 'H1', label: 'Heading 1' },
  { text: 'D', label: 'Display' },
];

/** The alignments, by value, and their icons. */
export const ALIGNS = [
  { name: 'Align left', value: ALIGN_LEFT, icon: AlignLeftIcon },
  { name: 'Align center', value: ALIGN_CENTER, icon: AlignCenterIcon },
  { name: 'Align right', value: ALIGN_RIGHT, icon: AlignRightIcon },
] as const;

// A button of a group: its name, its text or its look, whether pressed, what it does (none: to
// come, disabled)
export interface ButtonSpec {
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

/** Where the inspector draws: on the ribbon's line, or in the shell's panel, one row a setting. */
export type InspectorLayout = 'ribbon' | 'panel';

// The layout the places draw in, the ribbon's unless the panel says otherwise
const Layout = createContext<InspectorLayout>('ribbon');

// Whether a group of buttons already sits in a captioned row or block of the panel, so it does not
// draw a caption of its own
const InRow = createContext(false);

/** The suffix a group's name takes when the bricks differ. */
const MIXED = ' (mixed)';

// A panel's row: its caption on the left ("Mixed" under it when the bricks differ), its controls on
// the right; or, as a block, its caption above controls as wide as the panel. Named as a group when
// given a label (a group of buttons drawing its own row is already one)
function Row({
  label,
  caption,
  block = false,
  tip,
  children,
}: {
  label?: string | undefined;
  caption: string;
  block?: boolean;
  tip?: string | undefined;
  children: ReactNode;
}): ReactElement {
  const mixed = caption.endsWith(MIXED);

  return (
    <div
      role={label === undefined ? undefined : 'group'}
      aria-label={label}
      title={tip}
      className={block ? 'shell-insp-block' : 'shell-insp-row'}
    >
      <span className="shell-insp-label" aria-hidden="true">
        {mixed ? caption.slice(0, -MIXED.length) : caption}
        {mixed && <span className="shell-insp-mixed">Mixed</span>}
      </span>
      <div className="shell-insp-value">
        <InRow.Provider value={true}>{children}</InRow.Provider>
      </div>
    </div>
  );
}

// The buttons of one group: one Tab stop (the pressed one, else the first), the arrows, Home and
// End moving among them
export function ButtonGroup({
  label,
  kind,
  buttons,
  keepFocus = false,
}: {
  label: string;
  kind: 'swatches' | 'dots' | 'segments' | 'figures';
  buttons: ButtonSpec[];
  /** A press leaves the keyboard where it was: a text being written stays open. */
  keepFocus?: boolean;
}): ReactElement {
  const [focused, setFocused] = useState<number | undefined>(undefined);
  // In the panel, a group alone in its place is a row of its own, captioned by its name
  const layout = useContext(Layout);
  const inRow = useContext(InRow);
  const own = layout === 'panel' && !inRow;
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

  const group = (
    <div role="group" aria-label={label} className={`inspector-${kind}`} onKeyDown={onKeyDown}>
      {buttons.map((button, i) => (
        <button
          key={button.label}
          type="button"
          // A button drawn by an icon is named by its label; one with a word, by the word
          aria-label={
            button.icon !== undefined || button.text === undefined ? button.label : undefined
          }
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

  return own ? <Row caption={label}>{group}</Row> : group;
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
    const height = panel.current?.offsetHeight ?? 0;

    if (box) {
      // Under its button, or over it when the window's bottom would cut it (the panel's Arrange,
      // at its foot, opens its Order menu upwards)
      const below = box.bottom + 6;
      const room = below + height <= window.innerHeight - 8;
      setPlace({
        left: Math.max(8, Math.min(box.left, window.innerWidth - width - 8)),
        top: room ? below : Math.max(8, box.top - 6 - height),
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
  menu = false,
  children,
}: {
  title: string;
  label?: string;
  /** What the button shows in place of its title; null for its chevron alone. */
  face?: ReactNode;
  /** Whether the value is one of the panel's, the button then marked. */
  chosen?: boolean;
  /** In the shell's panel, whether it stays a drop-down (a long list) rather than open in place. */
  menu?: boolean;
  children: ReactNode;
}): ReactElement {
  const { open, setOpen } = useContext(OpenPanel);
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const panel = useContext(Layout) === 'panel';
  const shown = open === title;

  // In the shell's panel there is room: its controls open in place, under its title
  if (panel && !menu) {
    return (
      <Row label={label} caption={label} block>
        {children}
      </Row>
    );
  }

  const drop = (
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

  return panel ? <Row caption={title}>{drop}</Row> : drop;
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
 * InspectorActions
 *
 * Usage:  what the inspector's presses call, the same in the ribbon and in the shell's panel (see
 * Inspector for each).
 */
export interface InspectorActions {
  onEdit: (property: InspectorProperty, value: number | boolean) => void;
  onMoveToPage: () => void;
  onDelete: () => void;
  onOrder: (command: StackCommand) => void;
  orderable: () => Record<StackCommand, boolean>;
  onGroup?: (action: 'group' | 'ungroup') => void;
  onLock?: () => void;
  onOriginalProportions?: () => void;
  onReplaceIcon?: () => void;
  onPortal?: (action: PortalAction) => void;
  onAlign?: (edge: AlignEdge) => void;
  onDistribute?: (axis: DistributeAxis) => void;
  onDone: () => void;
}

/**
 * InspectorProps
 *
 * Usage:  the inspector's props: what is selected, its actions, and where it draws.
 */
export interface InspectorProps extends InspectorActions {
  state: ShownInspector;
  layout?: InspectorLayout;
}

/**
 * Inspector
 *
 * Args:
 *   - state:  what the bricks selected have
 *   - onEdit: called with the property pressed and its value
 *   - onMoveToPage, onDelete: the actions pressed (Duplicate is the fixed bar's,
 *              docs/specs/ribbon-unified.md)
 *   - onOrder: a command of the Order menu chosen; orderable: which would change something,
 *              read when the menu opens
 *   - onGroup: Group or Ungroup pressed (docs/specs/groups.md)
 *   - onLock: Lock or Unlock pressed (docs/specs/lock.md)
 *   - onOriginalProportions: a picture's "Original proportions" pressed (docs/specs/images.md)
 *   - onReplaceIcon: an icon's "Replace icon…" pressed (docs/specs/icon-library.md)
 *   - onPortal: Open page pressed (docs/specs/notebook.md, item 6)
 *   - onAlign, onDistribute: an alignment pressed, for two bricks or more (docs/specs/inspector-per-element.md)
 *   - onDone: Escape pressed, the keyboard to give back to the board
 *   - layout: 'ribbon' (the default), or 'panel' for the shell's inspector panel
 *              (docs/specs/whiteboard-shell.md, item 5), which draws the aside around it
 *
 * Returns: the selection's tab: its four places on the line, Arrange in the ribbon's pinned slot;
 *          in the panel, the same places one under the other, then Arrange
 */
export function Inspector({
  state,
  onEdit,
  onMoveToPage,
  onDelete,
  onOrder,
  orderable,
  onGroup = () => undefined,
  onLock = () => undefined,
  onOriginalProportions = () => undefined,
  onReplaceIcon = () => undefined,
  onPortal = () => undefined,
  onAlign = () => undefined,
  onDistribute = () => undefined,
  onDone,
  layout = 'ribbon',
}: InspectorProps): ReactElement {
  // A locked selection (docs/specs/lock.md): Locked and Unlock in place of its settings
  const locked = 'locked' in state && state.locked === true;
  const set = (property: InspectorProperty, value: number | boolean) => () => {
    onEdit(property, value);
  };
  const [open, setOpen] = useState<string | undefined>(undefined);
  // The Pencil's settings act on its next line, not on a selection: nothing to arrange
  const pencil = 'kind' in state && state.kind === 'pencil';
  // The panel draws the aside itself, its page's facts in it when nothing is selected
  const Host = layout === 'panel' ? 'div' : 'aside';

  return (
    <Layout.Provider value={layout}>
      <OpenPanel.Provider value={{ open, setOpen }}>
        <Host
          {...(layout === 'panel' ? {} : { 'aria-label': 'Inspector' })}
          className={layout === 'panel' ? 'shell-insp-body' : 'inspector'}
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
              {state.count === 1 && (
                <Place place="own">
                  <button type="button" className="inspector-group" onClick={onReplaceIcon}>
                    Replace icon…
                  </button>
                </Place>
              )}
              <Place place="look">
                <Palette title="Colour" value={state.color} set={set} />
              </Place>
              <AnglePlace angle={state.angle} set={set} />
            </>
          ) : state.cards ? (
            // A page card: its colour and, alone, Open page (docs/specs/page-cards-tile.md)
            <>
              {state.portal > 0 && (
                <Place place="own">
                  <button
                    type="button"
                    className="inspector-group"
                    onClick={() => {
                      onPortal('open');
                    }}
                  >
                    Open page
                  </button>
                </Place>
              )}
              <Place place="look">
                <Palette title="Fill" value={state.fill} set={set} />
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
              onMoveToPage={onMoveToPage}
              onDelete={onDelete}
              onOrder={onOrder}
              orderable={orderable}
              onGroup={onGroup}
              onLock={onLock}
              onAlign={onAlign}
              onDistribute={onDistribute}
            />
          )}
        </Host>
      </OpenPanel.Provider>
    </Layout.Provider>
  );
}

// One of the line's places (docs/specs/selection-tab.md, revision 2): its own, the look, the
// text, then the extras, each as wide as its content. The line wraps place by place, the last
// first, so the extras go behind the ribbon's "…" before the daily settings. An extra is named as
// a group when given a name (a single row of choices is named by itself)
export function Place({
  place,
  label,
  lead,
  tip,
  children,
}: {
  place: 'own' | 'look' | 'text' | 'extra';
  label?: string | undefined;
  /** A small grey icon before the controls, for a setting they cannot say (revision 3, item 1). */
  lead?: ReactElement;
  /** The setting's name and value, the place's tooltip. */
  tip?: string;
  children?: ReactNode;
}): ReactElement {
  // In the panel a named place is a row, its name the caption in place of its icon; another, a
  // stack of its rows
  if (useContext(Layout) === 'panel') {
    return label === undefined ? (
      <div title={tip} className={`shell-insp-place shell-insp-place-${place}`}>
        {children}
      </div>
    ) : (
      <Row label={label} caption={label} tip={tip}>
        {children}
      </Row>
    );
  }

  return (
    <div
      role={label === undefined ? undefined : 'group'}
      aria-label={label}
      title={tip}
      className={`inspector-place inspector-place-${place}`}
    >
      {lead && (
        <span className="inspector-lead" aria-hidden="true">
          {lead}
        </span>
      )}
      {children}
    </div>
  );
}

// Controls open on the line under one name, the name a group's ("Fill", "Border") as a section's
// was, so a test or a reader of the page finds them by it
function Inline({
  label,
  block = false,
  children,
}: {
  label: string;
  /** In the panel, its caption above controls as wide as the panel (a palette). */
  block?: boolean;
  children: ReactNode;
}): ReactElement {
  if (useContext(Layout) === 'panel') {
    return (
      <Row label={label} caption={label} block={block}>
        {children}
      </Row>
    );
  }

  return (
    <div role="group" aria-label={label} className="inspector-inline">
      {children}
    </div>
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
  const all = fill ? 'All fills' : 'All colours';

  // In the panel every colour shows, under the drop-down's name so it is found by it as well
  if (useContext(Layout) === 'panel') {
    return (
      <Inline label={named(title, value)} block>
        <div role="group" aria-label={all} className="shell-insp-palette">
          <ButtonGroup label={group} kind={kind} buttons={buttons} />
          <CustomColours
            field={fill ? 'fill' : 'color'}
            value={value}
            onPick={(paint) => {
              set(fill ? 'fill' : 'color', paint)();
            }}
          />
        </div>
      </Inline>
    );
  }

  return (
    <Inline label={named(title, value)}>
      <ButtonGroup label={group} kind={kind} buttons={buttons.slice(0, ON_LINE)} />
      <Section
        title={all}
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
  options: readonly { label: string; text?: string; icon?: ReactElement; value: T | undefined }[];
  set: Setter;
}): ReactElement {
  return (
    <ButtonGroup
      label={named(label, value)}
      kind="segments"
      buttons={options.map((option) => ({
        label: option.label,
        text: option.text ?? option.label,
        ...(option.icon === undefined ? {} : { icon: option.icon }),
        pressed: option.value !== undefined && value === option.value,
        press: option.value === undefined ? undefined : set(property, option.value),
      }))}
    />
  );
}

/** A box's border widths on the line (the Medium width is not there yet: docs/specs/inspector.md). */
export const BORDER_WIDTHS = [
  { label: 'None', value: BORDER_NONE },
  { label: 'Thin', value: BORDER_THIN },
  { label: 'Thick', value: BORDER_THICK },
];

// A text's size (docs/specs/free-values.md): S to XL, then any size from 8 to 128 units; the
// headings' sizes are presets of their own row
function TextSize({ value, set }: { value: Common<number>; set: Setter }): ReactElement {
  return (
    <FreeNumber
      label="Text size"
      unit="units"
      value={value}
      min={MIN_TEXT_PX}
      max={MAX_TEXT_PX}
      presets={BODY_SIZES.map((label, index) => ({
        label,
        text: label,
        value: TEXT_SIZES[index] ?? 0,
      }))}
      set={(size) => {
        set('textPx', size)();
      }}
    />
  );
}

// A border's width (docs/specs/free-values.md): the presets, then any half unit up to 12
function BorderWidth({ value, set }: { value: Common<number>; set: Setter }): ReactElement {
  return (
    <FreeNumber
      label="Border width"
      unit="units"
      value={value}
      min={0}
      max={MAX_BORDER_HALVES / 2}
      step={0.5}
      presets={BORDER_WIDTHS.map(({ label, value: preset }) => ({
        label,
        text: label,
        value: (BORDER_HALVES[preset] ?? 0) / 2,
      }))}
      set={(width) => {
        set('borderWidth', width)();
      }}
    />
  );
}

// A line's style drawn as a short stroke of that style, its name in its tooltip
const lineStyle = (style: 'solid' | 'dashed' | 'dotted'): ReactElement => (
  <span className={`inspector-stroke inspector-stroke-${style}`} />
);

/** A box's border styles, an extra (Dotted to come, shown disabled). */
const BORDER_STYLES = [
  { label: 'Solid', icon: lineStyle('solid'), value: false },
  { label: 'Dashed', icon: lineStyle('dashed'), value: true },
  { label: 'Dotted', icon: lineStyle('dotted'), value: undefined },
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
  const shaped = state.boxes;
  const own = shaped || state.portal > 0;

  return (
    <>
      {own && (
        <Place place="own">
          {/* One place for a box's shape and outline (docs/specs/inspector-per-element.md, items
            2 and 3); a note, a free text and a frame keep their shape */}
          {shaped && <ShapeBody state={state} set={set} />}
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
      )}

      {/* Every kind its own places, in one order (docs/specs/inspector-per-element.md, item
          4): its shape or layout, its fill and its opacity, its border and its style, its
          text and the text's colour, the lines' styles, its angle */}
      {/* A frame's layout, its own settings (selection-tab.md, revision 3, item 6) */}
      {state.frames && state.portal === 0 && <LayoutPlaces layout={state.layout} set={set} />}

      {boxed && (
        <Place place="look">
          <Palette title="Fill" value={state.fill} set={set} />
        </Place>
      )}
      {/* The fill's opacity (docs/specs/shape-settings.md, item 4), on the shapes that take it */}
      {state.opacity !== undefined && (
        <Place
          place="extra"
          label={named('Opacity', state.opacity)}
          lead={<OpacityIcon />}
          tip={
            state.opacity === 'mixed'
              ? 'Opacity of the fill: mixed'
              : `Opacity of the fill: ${String(state.opacity)} %`
          }
        >
          <FreeNumber
            label="Fill opacity"
            unit="%"
            value={state.opacity}
            min={0}
            max={100}
            presets={LOOK_OPACITIES.map((text) => ({
              label: `${text}%`,
              text,
              value: Number(text),
            }))}
            set={(value) => {
              set('lookOpacity', value)();
            }}
          />
        </Place>
      )}
      {boxed && (
        <Place place="look">
          <Inline label="Border">
            <BorderWidth value={state.borderWidth} set={set} />
          </Inline>
        </Place>
      )}
      {boxed && (
        <Place place="extra">
          <Choices
            label="Border style"
            value={state.dashed}
            property="dashed"
            options={BORDER_STYLES}
            set={set}
          />
        </Place>
      )}

      <Place place="text">
        {/* A frame's text is its title, always on the left (docs/specs/frames.md) */}
        <Inline label={state.frames ? 'Title' : 'Text'}>
          <TextSize value={state.textPx} set={set} />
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

      {/* A box's text colour, an "A" over its colour: Home's is the same (ribbon-tools.md) */}
      {boxed && (
        <Place place="extra">
          <TextColour
            value={state.color}
            onPick={(index) => {
              set('color', index)();
            }}
          />
        </Place>
      )}
      {/* A free text's colour is its text's: its whole palette */}
      {!boxed && (
        <Place place="look">
          <Palette title="Colour" value={state.color} set={set} />
        </Place>
      )}
      {/* A frame's title is one line of its size and colour: no lines' styles, no headings */}
      {/* The lines' styles (docs/specs/rich-text.md, item 5), Home's icons: every line of the
          bricks selected, or those under the caret of the text written; the headings' sizes in
          their drop-down */}
      {!state.frames && (
        <Place place="extra">
          {state.lineStyles && (
            <ButtonGroup
              label="Lines"
              kind="segments"
              keepFocus
              buttons={LINE_BUTTONS.map(({ style, text, icon: Glyph, property }) => ({
                label: text,
                icon: <Glyph />,
                pressed: state.lineStyles?.[style] ?? false,
                press: set(property, true),
              }))}
            />
          )}
          <Section title="Headings" face={<HeadingIcon />}>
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
          </Section>
        </Place>
      )}
      {!state.frames && <AnglePlace angle={state.angle} set={set} />}
    </>
  );
}

// The angle's place: its icon, its field and quarter turns, its value in its tooltip
function AnglePlace({ angle, set }: { angle: Common<number>; set: Setter }): ReactElement {
  return (
    <Place
      place="extra"
      label={named('Angle', angle)}
      lead={<AngleIcon />}
      tip={angle === 'mixed' ? 'Angle: mixed' : `Angle: ${String(Math.round(angle * 360) % 360)}°`}
    >
      <AngleBody angle={angle} set={set} />
    </Place>
  );
}

/**
 * TextColourMenu
 *
 * Args:    value: the colour shown under the A (none: ink); disabled: whether it does nothing
 *          (nothing selected); onPick: a colour picked, by its index
 * Returns: Home's text colour (docs/specs/selection-tab.md, revision 3, item 4): the same "A"
 *          drop-down as the selection's tab, its panel its own
 */
export function TextColourMenu({
  value,
  disabled = false,
  onPick,
}: {
  value: number | undefined;
  disabled?: boolean;
  onPick: (index: number) => void;
}): ReactElement {
  const [open, setOpen] = useState<string | undefined>(undefined);

  if (disabled) {
    return (
      <button
        type="button"
        className="ribbon-button ribbon-labelled ribbon-drop"
        aria-label="Text colour"
        title="Text colour"
        aria-disabled="true"
      >
        <TextColourIcon color={COLORS[value ?? 0]?.color ?? '#1D2128'} />
        <ChevronIcon />
      </button>
    );
  }

  return (
    <OpenPanel.Provider value={{ open, setOpen }}>
      <TextColour value={value ?? 0} onPick={onPick} />
    </OpenPanel.Provider>
  );
}

// The text's colour: an "A" over a bar of the colour, its eight colours in its panel; a colour
// picked closes it
function TextColour({
  value,
  onPick,
}: {
  value: Common<number>;
  onPick: (index: number) => void;
}): ReactElement {
  const { setOpen } = useContext(OpenPanel);
  const shown = value === 'mixed' ? undefined : COLORS[value];

  return (
    <Section
      title="Text colour"
      menu
      label={value === 'mixed' ? 'Text colour (mixed)' : `Text colour: ${shown?.name ?? 'Ink'}`}
      face={<TextColourIcon color={shown?.color ?? '#FFFFFF'} />}
    >
      <ButtonGroup
        label="Colours"
        kind="dots"
        buttons={COLORS.map((entry, index) => ({
          label: `Colour ${entry.name}`,
          color: entry.color,
          pressed: value === index,
          press: () => {
            onPick(index);
            setOpen(undefined);
          },
        }))}
      />
    </Section>
  );
}

// The Lines' buttons, a style each (docs/specs/rich-text.md, item 5)
// drawn by Home's icons, their names in their tooltips (revision 3, item 4)
const LINE_BUTTONS: {
  style: LineStyle;
  text: string;
  icon: () => ReactElement;
  property: InspectorProperty;
}[] = [
  { style: 'title', text: 'Title', icon: TitleIcon, property: 'lineTitle' },
  { style: 'bold', text: 'Bold', icon: BoldIcon, property: 'lineBold' },
  { style: 'italic', text: 'Italic', icon: ItalicIcon, property: 'lineItalic' },
  { style: 'mono', text: 'Mono', icon: MonoIcon, property: 'lineMono' },
  { style: 'bullet', text: 'Bullets', icon: BulletsIcon, property: 'lineBullet' },
];

/** The routes, by value: their names and icons (docs/specs/arrow-heads-and-curves.md). */
export const ROUTES = [
  { name: 'Elbow', value: ROUTE_ELBOW, icon: ElbowIcon },
  { name: 'Straight', value: ROUTE_STRAIGHT, icon: StraightIcon },
  { name: 'Curved', value: ROUTE_CURVED, icon: CurvedIcon },
] as const;

// The arrows' places (docs/specs/arrows.md, docs/specs/arrow-heads-and-curves.md): their ends and
// route, their colour and width, their labels' size; then dashes, Follows and Auto route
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

      <Place place="extra">
        <Choices
          label="Stroke style"
          value={state.dashed}
          property="arrowDashed"
          options={[
            { label: 'Solid', icon: lineStyle('solid'), value: false },
            { label: 'Dashed', icon: lineStyle('dashed'), value: true },
          ]}
          set={set}
        />
      </Place>
      {/* A free end hanging from the anchored one (docs/specs/free-anchors.md, item 3) */}
      {state.follows !== undefined && (
        <Place place="extra">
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
        </Place>
      )}
      {/* A route shaped by hand given back to the router (docs/specs/arrow-shaping.md) */}
      {state.shaped && (
        <Place place="extra">
          <button type="button" className="inspector-group" onClick={set('autoRoute', true)}>
            Auto route
          </button>
        </Place>
      )}
    </>
  );
}

/** The strokes' widths and kinds, by value (docs/specs/pencil.md). */
export const STROKE_WIDTH_NAMES = ['Thin', 'Medium', 'Thick'];
export const STROKE_KINDS = [
  { label: 'Pen', value: STROKE_PEN },
  { label: 'Highlighter', value: STROKE_HIGHLIGHTER },
];

// The strokes' places, and the Pencil's for its next line (docs/specs/pencil.md): pen or
// highlighter, the colour and the width; no text, so no Text place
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
    </>
  );
}

// The pictures' places (docs/specs/images.md): Original proportions and the download of one, its
// name and size in its tooltip; the border, its colour once there is one; then the angle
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
          <BorderWidth value={state.borderWidth} set={set} />
        </Inline>
        {state.bordered && <Palette title="Colour" value={state.color} set={set} />}
      </Place>
      <AnglePlace angle={state.angle} set={set} />
    </>
  );
}

// Arrange (docs/specs/selection-tab.md, item 1; ribbon-unified.md, item 10): Group or Ungroup,
// Order, Lock, Delete, Move to new page, the same for every kind, drawn in the ribbon's pinned
// slot so it never wraps
function Arrange({
  state,
  locked,
  onMoveToPage,
  onDelete,
  onOrder,
  orderable,
  onGroup,
  onLock,
  onAlign,
  onDistribute,
}: {
  state: ShownInspector;
  locked: boolean;
  onMoveToPage: () => void;
  onDelete: () => void;
  onOrder: (command: StackCommand) => void;
  orderable: () => Record<StackCommand, boolean>;
  onGroup: (action: 'group' | 'ungroup') => void;
  onLock: () => void;
  onAlign: (edge: AlignEdge) => void;
  onDistribute: (axis: DistributeAxis) => void;
}): ReactElement {
  const slot = useContext(PinnedSlot);
  const panel = useContext(Layout) === 'panel';
  const grouping = 'grouping' in state ? state.grouping : undefined;
  const summary = 'groupSummary' in state ? state.groupSummary : undefined;
  // The Order menu's entries while it is open, which would change something
  const [ordering, setOrdering] = useState<Record<StackCommand, boolean> | undefined>(undefined);
  const [orderButton, setOrderButton] = useState<HTMLButtonElement | null>(null);

  // Two bricks or more line up (docs/specs/inspector-per-element.md, item 1): what the floating
  // bar held, now here; arrows and a locked selection keep where they are
  const aligned = !locked && !('kind' in state) && state.count > 1;

  const content = (
    <div role="group" aria-label="Arrange" className="inspector-actions">
      {aligned && (
        <div role="group" aria-label="Align" className="inspector-align">
          {ALIGN_BUTTONS.map(({ label, edge, icon: Glyph }) => (
            <IconButton
              key={edge}
              label={label}
              icon={<Glyph />}
              press={() => {
                onAlign(edge);
              }}
            />
          ))}
          {DISTRIBUTE_BUTTONS.map(({ label, axis, icon: Glyph }) => (
            <IconButton
              key={axis}
              label={label}
              icon={<Glyph />}
              press={() => {
                onDistribute(axis);
              }}
            />
          ))}
        </div>
      )}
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
      <IconButton
        label="Move to new page (Ctrl+Alt+F)"
        icon={<MoveToIcon />}
        press={onMoveToPage}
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

  // In the panel, the last block, under its caption; on the line, in the ribbon's pinned slot
  if (panel) {
    return (
      <div className="shell-insp-block shell-insp-arrange">
        <span className="shell-insp-label" aria-hidden="true">
          Arrange
        </span>
        {content}
      </div>
    );
  }

  return slot ? createPortal(content, slot) : content;
}

// The alignments and spacings of Arrange, in the order the floating bar had them, named by their
// edges so they are not taken for the text's alignment
const ALIGN_BUTTONS: readonly { label: string; edge: AlignEdge; icon: () => ReactElement }[] = [
  { label: 'Align left edges', edge: 'left', icon: AlignLeftEdgesIcon },
  { label: 'Align centres', edge: 'centre', icon: AlignCentresIcon },
  { label: 'Align right edges', edge: 'right', icon: AlignRightEdgesIcon },
  { label: 'Align top edges', edge: 'top', icon: AlignTopsIcon },
  { label: 'Align middles', edge: 'middle', icon: AlignMiddlesIcon },
  { label: 'Align bottom edges', edge: 'bottom', icon: AlignBottomsIcon },
];
const DISTRIBUTE_BUTTONS: readonly {
  label: string;
  axis: DistributeAxis;
  icon: () => ReactElement;
}[] = [
  { label: 'Distribute across', axis: 'across', icon: DistributeAcrossIcon },
  { label: 'Distribute down', axis: 'down', icon: DistributeDownIcon },
];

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
export const ORDER_ENTRIES: { command: StackCommand; label: string; keys: string }[] = [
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

/** A rectangle's corners, slants and points as presets of their free values
 * (docs/specs/shape-settings.md, free-values.md): the corners' radius in units, a pill's
 * PILL_RADIUS; the slant and the points in percents of the height. */
const LOOK_CORNERS = [
  { name: 'Default', value: 8 },
  { name: 'Square', value: 0 },
  { name: 'Large', value: 16 },
  { name: 'Pill', value: PILL_RADIUS },
];
// From the left lean to the right
const LOOK_SLANTS = [
  { text: '−30', value: -30 },
  { text: '−15', value: -15 },
  { text: '0', value: 0 },
  { text: '15', value: 15 },
  { text: '30', value: 30 },
];
const LOOK_POINTS = ['0', '15', '25', '50'];
const LOOK_OPACITIES = ['100', '75', '50', '25'];

/**
 * FreeNumber
 *
 * Usage:  one free value (docs/specs/free-values.md): its presets as buttons, then a slider and
 *         its number, typed or stepped with ↑ and ↓. The value applies when the slider is let go,
 *         the number entered or left, so a drag makes one step of the history. Values are held to
 *         their range and to multiples of `step`.
 */
function FreeNumber({
  label,
  unit,
  value,
  min,
  max,
  step = 1,
  presets,
  set,
}: {
  label: string;
  unit: string;
  value: Common<number>;
  min: number;
  max: number;
  step?: number;
  presets: { label: string; text: string; value: number }[];
  set: (value: number) => void;
}): ReactElement {
  const [draft, setDraft] = useState<number | undefined>(undefined);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const shown = draft ?? (value === 'mixed' ? min : value);
  const apply = (next: number): void => {
    setDraft(undefined);
    setTyped(undefined);

    if (Number.isFinite(next)) {
      const held = Math.min(max, Math.max(min, Math.round(next / step) * step));

      if (held !== value) {
        set(held);
      }
    }
  };

  return (
    <div className="free-number">
      <ButtonGroup
        label={label}
        kind="segments"
        buttons={presets.map((preset) => ({
          label: preset.label,
          text: preset.text,
          pressed: value === preset.value,
          press: () => {
            apply(preset.value);
          },
        }))}
      />
      <div className="free-number-row">
        <input
          type="range"
          className="free-number-slider"
          aria-label={`${label}, any value`}
          min={min}
          max={max}
          step={step}
          value={shown}
          onChange={(event) => {
            setDraft(Number(event.target.value));
          }}
          onPointerUp={() => {
            apply(shown);
          }}
          onKeyUp={() => {
            apply(shown);
          }}
        />
        <input
          type="number"
          className="free-number-field"
          aria-label={`${label}, in ${unit}`}
          min={min}
          max={max}
          step={step}
          value={typed ?? (value === 'mixed' && draft === undefined ? '' : String(shown))}
          placeholder={value === 'mixed' ? 'Mixed' : undefined}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              apply(Number(typed ?? shown));
            } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
              event.preventDefault();
              apply(Number(typed ?? shown) + (event.key === 'ArrowUp' ? step : -step));
            }
          }}
          onBlur={() => {
            if (typed !== undefined) {
              apply(Number(typed));
            }
          }}
        />
        <span className="free-number-unit">{unit}</span>
      </div>
    </div>
  );
}

// The Shape place (docs/specs/inspector-per-element.md, items 2 and 3): Rectangle, Ellipse and
// Diamond, then the outlines a rectangle takes, Dot last, the one the bricks have pressed (none
// for an outline of its own or bricks that differ); then a rectangle's corners, slant and points,
// each any value (free-values.md), but on a dot, which has none to set
function ShapeBody({ state, set }: { state: InspectorState; set: Setter }): ReactElement {
  const { radius, slant, points } = state;
  // Slant and points belong to today's outline: a figure has neither (docs/specs/more-shapes.md)
  const form = typeof state.form === 'number' ? SHAPE_FORMS[state.form] : undefined;
  const figured = (form?.figure ?? FIGURE_NONE) !== FIGURE_NONE;
  // A curved figure has no corner to round
  const rounded = figureRounds(form?.figure ?? FIGURE_NONE);

  return (
    <>
      <ButtonGroup
        label={named('Shape', state.form)}
        kind="figures"
        buttons={SHAPE_FORMS.map(({ name }, index) => {
          const Drawn = FORM_ICONS[index] ?? FormRectangleIcon;

          return {
            label: name,
            icon: <Drawn />,
            pressed: state.form === index,
            press: set('form', index),
          };
        })}
      />
      {state.rectangles && state.form !== DOT_FORM && (
        <>
          {rounded && (
            <FreeNumber
              label="Corners"
              unit="units"
              value={radius}
              min={0}
              max={PILL_RADIUS}
              presets={LOOK_CORNERS.map(({ name, value }) => ({
                label: `Corners ${name}`,
                text: name,
                value,
              }))}
              set={(value) => {
                set('lookCorners', value)();
              }}
            />
          )}
          {!figured && (
            <>
              <FreeNumber
                label="Slant"
                unit="%"
                value={slant}
                min={-MAX_SLANT}
                max={MAX_SLANT}
                presets={LOOK_SLANTS.map(({ text, value }) => ({
                  label: `Slant ${text} %`,
                  text,
                  value,
                }))}
                set={(value) => {
                  set('lookSlant', value)();
                }}
              />
              <FreeNumber
                label="Points"
                unit="%"
                value={points}
                min={0}
                max={MAX_POINTS}
                presets={LOOK_POINTS.map((text) => ({
                  label: `Points ${text} %`,
                  text,
                  value: Number(text),
                }))}
                set={(value) => {
                  set('lookPoints', value)();
                }}
              />
            </>
          )}
        </>
      )}
    </>
  );
}

// The Shape place's choices drawn, in SHAPE_FORMS' order
const FORM_ICONS = [
  FormRectangleIcon,
  FormEllipseIcon,
  FormDiamondIcon,
  FormTerminalIcon,
  FormInputIcon,
  FormPreparationIcon,
  FormDotIcon,
  FormTriangleIcon,
  FormStarIcon,
  FormCrossIcon,
  FormArrowIcon,
  FormCalloutIcon,
  FormDocumentIcon,
  FormCylinderIcon,
  FormCloudIcon,
];

/** A layout's modes, by value, drawn as what they do (docs/specs/container-layout.md). */
export const LAYOUT_MODES = [
  { name: 'Free', value: LAYOUT_NONE, icon: LayoutFreeIcon },
  { name: 'Column', value: LAYOUT_COLUMN, icon: LayoutColumnIcon },
  { name: 'Row', value: LAYOUT_ROW, icon: LayoutRowIcon },
  { name: 'Grid', value: LAYOUT_GRID, icon: LayoutGridIcon },
  // The graph modes (docs/specs/auto-layout.md, item 14)
  { name: 'Tree', value: LAYOUT_TREE, icon: LayoutTreeIcon },
  { name: 'Layers', value: LAYOUT_LAYERS, icon: LayoutLayersIcon },
  { name: 'Radial', value: LAYOUT_RADIAL, icon: LayoutRadialIcon },
];
const LAYOUT_DIRECTIONS = [
  { name: 'Down', value: DIRECTION_DOWN, text: '↓' },
  { name: 'Right', value: DIRECTION_RIGHT, text: '→' },
];
const LAYOUT_CHILDREN = [
  { name: 'Stretch', icon: AlignStretchIcon },
  { name: 'Start', icon: AlignStartIcon },
  { name: 'Middle', icon: AlignMiddleIcon },
  { name: 'End', icon: AlignEndIcon },
];
// The spacings and margins by a size's name, the number in the tooltip (revision 3, item 6)
const GAP_NAMES = ['0', 'S', 'M', 'L', 'XL'];
const GRAPH_GAP_NAMES = ['XS', 'S', 'M', 'L', 'XL'];
const PADDING_NAMES = ['0', 'S', 'M', 'L'];

// A frame's layout on the line (docs/specs/container-layout.md, item 9; selection-tab.md,
// revision 3, item 6): the mode, a drop-down of pictures named under them; with one, its spacing
// and margin, then what the mode uses: the children's alignment across a column, a row or a grid,
// a grid's columns, a tree's or layers' direction. Frames whose layouts differ show none pressed
function LayoutPlaces({ layout, set }: { layout: Common<number>; set: Setter }): ReactElement {
  const shown = layout === 'mixed' ? undefined : unpackLayout(layout);
  const mode = shown?.mode;
  const graph = mode !== undefined && isGraphMode(mode);
  const gaps: readonly number[] = graph ? GRAPH_GAPS : LAYOUT_GAPS;
  const gapNames = graph ? GRAPH_GAP_NAMES : GAP_NAMES;
  const current = LAYOUT_MODES.find((entry) => entry.value === mode);
  const Current = current?.icon ?? LayoutFreeIcon;
  const { setOpen } = useContext(OpenPanel);

  return (
    <>
      <Place place="own">
        <Section
          title="Layout"
          menu
          label={layout === 'mixed' ? 'Layout (mixed)' : `Layout: ${current?.name ?? 'Free'}`}
          face={
            <span className="inspector-face-mode">
              <Current />
              <span>{layout === 'mixed' ? 'Mixed' : (current?.name ?? 'Free')}</span>
            </span>
          }
        >
          <div role="group" aria-label="Layout mode" className="inspector-modes">
            {LAYOUT_MODES.map((entry) => (
              <button
                key={entry.name}
                type="button"
                aria-pressed={mode === entry.value}
                onClick={() => {
                  set('layoutMode', entry.value)();
                  setOpen(undefined);
                }}
              >
                <entry.icon />
                <span>{entry.name}</span>
              </button>
            ))}
          </div>
        </Section>
      </Place>
      {mode !== undefined && mode !== LAYOUT_NONE && shown && (
        <>
          <Place
            place="own"
            label="Spacing"
            lead={<SpacingIcon />}
            tip={`Spacing between the bricks: ${String(gaps[shown.gap] ?? 0)}`}
          >
            <ButtonGroup
              label="Gap"
              kind="segments"
              buttons={gaps.map((gap, index) => ({
                label: `Gap ${String(gap)}`,
                text: gapNames[index] ?? String(gap),
                pressed: shown.gap === index,
                press: set('layoutGap', index),
              }))}
            />
          </Place>
          <Place
            place="own"
            label="Margin"
            lead={<MarginIcon />}
            tip={`Margin inside the frame's edge: ${String(LAYOUT_PADDINGS[shown.padding] ?? 0)}`}
          >
            <ButtonGroup
              label="Padding"
              kind="segments"
              buttons={LAYOUT_PADDINGS.map((padding, index) => ({
                label: `Padding ${String(padding)}`,
                text: PADDING_NAMES[index] ?? String(padding),
                pressed: shown.padding === index,
                press: set('layoutPadding', index),
              }))}
            />
          </Place>
          {mode === LAYOUT_GRID && (
            <Place place="own" label="Columns" tip={`Columns: ${String(shown.columns)}`}>
              <div className="inspector-stepper">
                <button
                  type="button"
                  aria-label="Fewer columns"
                  disabled={shown.columns <= MIN_LAYOUT_COLUMNS}
                  onClick={set('layoutColumns', shown.columns - 1)}
                >
                  −
                </button>
                <span aria-label="Columns" role="status">
                  {shown.columns}
                </span>
                <button
                  type="button"
                  aria-label="More columns"
                  disabled={shown.columns >= MAX_LAYOUT_COLUMNS}
                  onClick={set('layoutColumns', shown.columns + 1)}
                >
                  +
                </button>
              </div>
            </Place>
          )}
          {(mode === LAYOUT_TREE || mode === LAYOUT_LAYERS) && (
            <Place place="own" tip="Direction">
              <ButtonGroup
                label="Direction"
                kind="segments"
                buttons={LAYOUT_DIRECTIONS.map(({ name, value, text }) => ({
                  label: `Direction ${name}`,
                  text,
                  pressed: shown.direction === value,
                  press: set('layoutDirection', value),
                }))}
              />
            </Place>
          )}
          {!graph && (
            <Place place="own" tip="The bricks aligned across the layout">
              <ButtonGroup
                label="Children"
                kind="segments"
                buttons={LAYOUT_CHILDREN.map(({ name, icon: Align }, value) => ({
                  label: `Children ${name}`,
                  icon: <Align />,
                  pressed: shown.children === value,
                  press: set('layoutChildren', value),
                }))}
              />
            </Place>
          )}
        </>
      )}
    </>
  );
}

// The angle (docs/specs/rotation.md, Key functionality 5), an extra: a field in degrees, set on Enter or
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
          ↺
        </button>
        <button
          type="button"
          aria-label="Turn 90° right"
          title="Turn 90° right"
          onClick={set('turnBy', 0.25)}
        >
          ↻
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
      : state.cards
        ? 'Card'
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
