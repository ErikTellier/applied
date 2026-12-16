// The sections several panels share (docs/specs/inspector-figma.md, Key functionality 2 and 3):
// Layout (W, H, X, Y, the angle and a quarter turn, a rectangle's corners, slant and points),
// Fill, Stroke, Text, Align and Distribute, Arrange, and a locked selection's; with the palettes,
// sizes and choices they offer. In Simplified (docs/specs/layers-and-modes.md, item 4) each says here
// what it keeps: Layout gives way to the corners (CornerChoices), Shadow to nothing, a colour is
// swatches, and Text is its style, size, alignment and colour. Each panel (box.tsx, note.tsx…) lists its own in its order; the
// sessions of wave 2 add their rows here or in their panel's file.
import { useRef, useState, type ReactElement } from 'react';
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  ALIGN_RIGHT,
  BORDER_HALVES,
  BORDER_NONE,
  BORDER_THICK,
  BORDER_THIN,
  BRICK_COLORS,
  BRICK_TEXT_COLORS,
  FONT_FAMILIES,
  FONT_WEIGHTS,
  fontOf,
  fontWeight,
  MAX_BORDER_HALVES,
  MAX_BRICK_SIDE,
  MAX_LINE_HEIGHT,
  MAX_SHADOW_BLUR,
  MAX_SHADOW_OFFSET,
  MAX_TEXT_UNITS,
  MIN_LINE_HEIGHT,
  MIN_SHADOW_OFFSET,
  MIN_TEXT_PX,
  SIZING_FILL,
  SIZING_FIXED,
  SIZING_HUG,
  TEXT_SIZES,
} from '@applied/contracts/brick';
import {
  ALIGN_END,
  ALIGN_FILL,
  ALIGN_FRAME,
  ALIGN_MIDDLE,
  ALIGN_START,
  MAX_GRID_COLUMNS,
} from '@applied/contracts/layout-more';
import {
  FIGURE_NONE,
  figureRounds,
  MAX_POINTS,
  MAX_SLANT,
  PILL_RADIUS,
} from '@applied/contracts/look';
import type { AlignEdge, DistributeAxis } from '../../board/align.js';
import { TextStyleMenu } from './text-styles.js';
import { DOT_FORM, SHAPE_FORMS, type InspectorProperty } from '../../board/inspector-edits.js';
import { OWN_SIDE } from '../../board/layout-edits.js';
import type {
  ChildState,
  Common,
  InspectorState,
  PortalAction,
  ShownInspector,
} from '../../board/inspector-state.js';
import { imageUrl } from '../../board/image-cache.js';
import { boardPaints, COLOR_ROW } from '../../board/palette-glsl.js';
import type { LineStyle } from '../../board/rich-edits.js';
import { FIRST_PRESET, SHADOW_PRESETS, type PictureState } from '../../board/shadow-edits.js';
import type { StackCommand } from '../../board/stacking.js';
import { drawnFace, faceFamily } from '../../board/text-faces.js';
import {
  AlignEndIcon,
  AlignMiddleIcon,
  AlignStartIcon,
  AlignStretchIcon,
  BoldIcon,
  DeleteIcon,
  ItalicIcon,
  LockIcon,
  MoveToIcon,
  OrderIcon,
} from '../icons.js';
import {
  AlignBottomsIcon,
  AlignCentresIcon,
  AlignLeftEdgesIcon,
  AlignMiddlesIcon,
  AlignRightEdgesIcon,
  AlignTopsIcon,
  DistributeAcrossIcon,
  DistributeDownIcon,
} from '../shell/selection-icons.js';
import {
  ColourRow,
  type ColourProps,
  IconButton,
  IconChoices,
  ICONS,
  MenuField,
  MinusIcon,
  NumberField,
  PlusIcon,
  Popover,
  Row,
  Section,
  shownNumber,
  Spacer,
  type IconChoice,
  type MenuEntry,
  type PaletteEntry,
} from './controls.js';
import { FILL_ROW } from '../../board/palette-glsl.js';
import { PageColours } from '../colour-picker.js';
import { useSimplified } from '../shell/mode.js';
import { Swatches } from './swatches.js';

/**
 * InspectorActions
 *
 * Usage:  what the inspector's presses call (see Inspector for each).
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
  /** The boxes selected filled with a picture's file (docs/specs/shadow-and-image-fill.md). */
  onPictureFill?: (file: File) => void;
  onPortal?: (action: PortalAction) => void;
  onAlign?: (edge: AlignEdge) => void;
  onDistribute?: (axis: DistributeAxis) => void;
  onDone: () => void;
}

/** What sets a property: the panel's onEdit. */
export type Edit = InspectorActions['onEdit'];

/** A panel's props: what the bricks selected have, and what its presses call. */
export interface PanelProps {
  state: InspectorState;
  edit: Edit;
  actions: InspectorActions;
}

/** The fills, in BRICK_FILLS' order: their names, colours and borders (the design's). */
export const FILLS: readonly (PaletteEntry & { name: string })[] = [
  { name: 'white', color: '#FFFFFF', border: '#D5D9DF' },
  { name: 'grey', color: '#ECEEF1', border: '#CDD1D7' },
  { name: 'blue', color: '#DCE8FF', border: '#B6C9EE' },
  { name: 'green', color: '#DDF3E4', border: '#B8DCC4' },
  { name: 'yellow', color: '#FFF1C2', border: '#E8D48F' },
  { name: 'orange', color: '#FFE6D1', border: '#F0C9A4' },
  { name: 'pink', color: '#FDE0E6', border: '#EDBCC7' },
  { name: 'purple', color: '#ECE3FF', border: '#CEBFF0' },
];

/** The colours, in BRICK_COLORS' order: their names and their CSS colours. */
export const COLORS: readonly PaletteEntry[] = [
  'Ink',
  'Grey',
  'Blue',
  'Green',
  'Amber',
  'Orange',
  'Red',
  'Violet',
].map((name, index) => ({
  name,
  color: `#${(BRICK_COLORS[index] ?? 0).toString(16).padStart(6, '0').toUpperCase()}`,
}));

/** The texts' colours, the same names, darker for reading (BRICK_TEXT_COLORS). */
export const TEXT_COLORS: readonly PaletteEntry[] = COLORS.map((entry, index) => ({
  name: entry.name,
  color: `#${(BRICK_TEXT_COLORS[index] ?? 0).toString(16).padStart(6, '0').toUpperCase()}`,
}));

/**
 * colourOf
 *
 * Args:    value: the selection's colour; edit: the panel's
 * Returns: the colour of what has one alone: an icon, an arrow, a pencil's stroke
 */
export const colourOf = (value: Common<number>, edit: Edit): ColourProps => ({
  label: 'Colour',
  field: 'color',
  value,
  entries: COLORS,
  palette: 'Colours',
  prefix: 'Colour',
  set: (paint) => {
    edit('color', paint);
  },
});

/** The body's text sizes, in TEXT_SIZES' order (docs/specs/free-text.md). */
export const BODY_SIZES = ['S', 'M', 'L', 'XL'];

/** The text styles of the Text section's menu: the body, then the headings' sizes. */
export const TEXT_STYLES = [
  { label: 'Body', code: 1 },
  { label: 'H3', code: 4 },
  { label: 'H2', code: 5 },
  { label: 'H1', code: 6 },
  { label: 'Display', code: 7 },
] as const;

// The weights' names, in FONT_WEIGHTS' order (docs/specs/typography.md)
const WEIGHT_NAMES = ['Regular', 'Medium', 'Semibold', 'Bold'];

// Today's line height, 20/14, as a whole percent: what Auto steps from
const AUTO_LINE_HEIGHT = 143;

// The line heights behind the field's chevron, in percent of the size; 0 is Auto
const LINE_HEIGHTS = [
  { label: 'Auto', value: 0, note: String(AUTO_LINE_HEIGHT) },
  { label: '100', value: 100 },
  { label: '120', value: 120 },
  { label: '150', value: 150 },
  { label: '200', value: 200 },
];

/** The alignments, by value, and their icons. */
export const ALIGNS: readonly IconChoice<number>[] = [
  { label: 'Align left', value: ALIGN_LEFT, icon: <ICONS.alignLeft /> },
  { label: 'Align center', value: ALIGN_CENTER, icon: <ICONS.alignCentre /> },
  { label: 'Align right', value: ALIGN_RIGHT, icon: <ICONS.alignRight /> },
];

/** A box's border widths, presets of its free width (docs/specs/free-values.md). */
export const BORDER_WIDTHS = [
  { label: 'None', value: BORDER_NONE },
  { label: 'Thin', value: BORDER_THIN },
  { label: 'Thick', value: BORDER_THICK },
];

/** The lines' styles the Text section toggles (docs/specs/rich-text.md, item 5); a title line is
 * Ctrl+Alt+1, the menu's headings sizing the whole text. */
const LINE_STYLES: readonly (IconChoice<InspectorProperty> & { style: LineStyle })[] = [
  { label: 'Bold', style: 'bold', value: 'lineBold', icon: <BoldIcon />, keys: 'Ctrl+B' },
  { label: 'Italic', style: 'italic', value: 'lineItalic', icon: <ItalicIcon />, keys: 'Ctrl+I' },
  { label: 'Mono', style: 'mono', value: 'lineMono', icon: <ICONS.mono />, keys: 'Ctrl+E' },
  {
    label: 'Bullets',
    style: 'bullet',
    value: 'lineBullet',
    icon: <ICONS.bullets />,
    keys: 'Ctrl+Shift+8',
  },
];

/** A rectangle's corners as icons, presets of their radius in units (docs/specs/shape-settings.md). */
const CORNERS: readonly IconChoice<number>[] = [
  { label: 'Square', value: 0, icon: <ICONS.cornerSquare /> },
  { label: 'Default', value: 8, icon: <ICONS.cornerDefault /> },
  { label: 'Large', value: 16, icon: <ICONS.cornerLarge /> },
  { label: 'Pill', value: PILL_RADIUS, icon: <ICONS.cornerPill /> },
];
const SLANTS = [-30, -15, 0, 15, 30];
const POINTS = [0, 15, 25, 50];

// The presets of a field in percents
const percents = (values: readonly number[]): { label: string; value: number }[] =>
  values.map((value) => ({ label: `${value < 0 ? '−' : ''}${String(Math.abs(value))} %`, value }));

/**
 * nearestIndex
 *
 * Args:    values: a preset's values, by index; value: one typed
 * Returns: the index of the value nearest it: the fields whose values are presets still
 *          (arrows' and strokes' widths) take the one nearest what is typed
 */
export function nearestIndex(values: readonly number[], value: number): number {
  let best = 0;

  values.forEach((preset, index) => {
    if (Math.abs(preset - value) < Math.abs((values[best] ?? 0) - value)) {
      best = index;
    }
  });

  return best;
}

// How a side is sized, as its menu and its field say it (docs/specs/frame-sizing.md, item 3)
const SIZINGS = [
  { label: 'Fixed', value: SIZING_FIXED, tag: undefined },
  { label: 'Hug contents', value: SIZING_HUG, tag: 'Hug' },
  { label: 'Fill container', value: SIZING_FILL, tag: 'Fill' },
];

// What the sizing of a layout's child or frame adds to its W or H field: the word after the value,
// and the menu of those it may take (none for one alone)
function sizingOfField(
  side: 'Width' | 'Height',
  state: InspectorState,
  edit: Edit,
): { tag?: string | undefined; choices?: { menu: string; entries: MenuEntry[] } } {
  if (!state.sizing) {
    return {};
  }

  const wide = side === 'Width';
  const value = wide ? state.sizing.width : state.sizing.height;
  const offers = wide ? state.sizing.widthOffers : state.sizing.heightOffers;
  const offered = SIZINGS.filter((one) => (offers & (1 << one.value)) !== 0);
  const bounds = boundsOf(side, state, edit);
  const tag = SIZINGS.find((one) => one.value === value)?.tag;

  return offered.length < 2 && bounds.length === 0
    ? { tag }
    : {
        tag,
        choices: {
          menu: `${side} sizing`,
          entries: [
            ...offered.map((one) => ({
              label: one.label,
              name: `${side} ${one.label}`,
              chosen: one.value === value,
              choose: () => {
                edit(wide ? 'sizeWidth' : 'sizeHeight', one.value);
              },
            })),
            ...bounds,
          ],
        },
      };
}

// The bounds of each side (docs/specs/layouts-without-limits.md, step 4)
const BOUNDS = {
  Width: [
    { property: 'minWidth', label: 'Least width', icon: <ICONS.leastWidth /> },
    { property: 'maxWidth', label: 'Largest width', icon: <ICONS.largestWidth /> },
  ],
  Height: [
    { property: 'minHeight', label: 'Least height', icon: <ICONS.leastHeight /> },
    { property: 'maxHeight', label: 'Largest height', icon: <ICONS.largestHeight /> },
  ],
} as const;

// The entries of W's or H's menu that hold the side within a bound: the one it has at first, its
// field then shown under W and H; none again when it has one
function boundsOf(side: 'Width' | 'Height', state: InspectorState, edit: Edit): MenuEntry[] {
  const { child } = state;

  return child
    ? BOUNDS[side].map(({ property, label }, i) => {
        const bound = child[property];
        return {
          label,
          chosen: bound !== 0,
          apart: i === 0,
          note: typeof bound === 'number' && bound > 0 ? shownNumber(bound) : undefined,
          choose: () => {
            edit(property, bound === 0 ? OWN_SIDE : 0);
          },
        };
      })
    : [];
}

// A child's own alignment, by value (ALIGN_FRAME to ALIGN_FILL)
const ALIGN_SELF = [
  { label: 'As the frame says', value: ALIGN_FRAME, icon: <ICONS.asFrame /> },
  { label: 'Start', value: ALIGN_START, icon: <AlignStartIcon /> },
  { label: 'Middle', value: ALIGN_MIDDLE, icon: <AlignMiddleIcon /> },
  { label: 'End', value: ALIGN_END, icon: <AlignEndIcon /> },
  { label: 'Fill', value: ALIGN_FILL, icon: <AlignStretchIcon /> },
];

// The bounds that are set, under W and H: a row for the width's, one for the height's
function BoundRows({ child, edit }: { child: ChildState; edit: Edit }): ReactElement {
  return (
    <>
      {(['Width', 'Height'] as const).map((side) => {
        const set = BOUNDS[side].filter(({ property }) => child[property] !== 0);

        return set.length === 0 ? null : (
          <Row key={side}>
            {set.map(({ property, label, icon }) => (
              <NumberField
                key={property}
                label={label}
                lead={icon}
                value={child[property]}
                min={0}
                max={MAX_BRICK_SIDE}
                set={(value) => {
                  edit(property, value);
                }}
              />
            ))}
            {set.length === 1 && <span className="insp-grow" />}
            <Spacer />
          </Row>
        );
      })}
    </>
  );
}

// What a child asks of its frame's layout: the cells of a grid it takes, and where it lies apart from
// the others
function ChildRows({ child, edit }: { child: ChildState; edit: Edit }): ReactElement {
  return (
    <>
      {child.spanColumns !== undefined && child.spanRows !== undefined && (
        <Row>
          <NumberField
            label="Columns taken"
            lead={<ICONS.spanColumns />}
            value={child.spanColumns}
            min={1}
            max={MAX_GRID_COLUMNS}
            set={(value) => {
              edit('spanColumns', value);
            }}
          />
          <NumberField
            label="Rows taken"
            lead={<ICONS.spanRows />}
            value={child.spanRows}
            min={1}
            max={MAX_GRID_COLUMNS}
            set={(value) => {
              edit('spanRows', value);
            }}
          />
          <Spacer />
        </Row>
      )}
      {child.align !== undefined && (
        <Row>
          <IconChoices
            label="Align in the frame"
            value={child.align}
            choices={ALIGN_SELF}
            choose={(value) => {
              edit('alignSelf', value);
            }}
          />
          <Spacer />
        </Row>
      )}
    </>
  );
}

// Whether the bricks have corners to round: a rectangle's outline that has some, or a frame
function rounds(state: InspectorState): boolean {
  const form = typeof state.form === 'number' ? SHAPE_FORMS[state.form] : undefined;

  return state.rectangles
    ? state.form !== DOT_FORM && figureRounds(form?.figure ?? FIGURE_NONE)
    : state.rounded;
}

/**
 * CornerChoices
 *
 * Args:    state, edit: the panel's
 * Returns: the four corners as icons, for the bricks that have some (none otherwise)
 */
export function CornerChoices({
  state,
  edit,
}: {
  state: InspectorState;
  edit: Edit;
}): ReactElement | null {
  return rounds(state) ? (
    <IconChoices
      label="Corners"
      value={state.radius}
      choices={CORNERS}
      choose={(value) => {
        edit('lookCorners', value);
      }}
    />
  ) : null;
}

/**
 * LayoutSection
 *
 * Args:
 *   - state, edit: the panel's
 *   - lock:        whether the ratio lock is offered (not for a free text)
 *   - turns:       whether the bricks turn (a frame does not): the angle's row
 *   - original:    a picture's Original proportions, pressed
 *   - corners:     whether a rectangle's corners, slant and points, or a frame's corners, are
 *                  offered here
 *
 * Returns: W and H (a free text's H reading Auto, its W Auto when it follows its text), the ratio
 *          lock, X and Y (a layout's child's and frame's W and H with how they are sized, and
 *          its menu: docs/specs/frame-sizing.md; the bounds set there under them, then the cells it
 *          takes and its own alignment: docs/specs/layouts-without-limits.md, step 4); the angle and a quarter turn; a rectangle's
 *          corners as a field and four icons, then its slant and points; beside a frame's corners,
 *          whether it clips what it holds (docs/specs/layouts-without-limits.md, item 12); nothing
 *          in Simplified
 */
export function LayoutSection({
  state,
  edit,
  lock = true,
  turns = true,
  original,
  corners = false,
}: {
  state: InspectorState;
  edit: Edit;
  lock?: boolean;
  turns?: boolean;
  original?: (() => void) | undefined;
  corners?: boolean;
}): ReactElement | null {
  // The lock's own state, its default by kind (a picture and an icon keep their ratio)
  const [ratio, setRatio] = useState(state.ratio);
  const simplified = useSimplified();
  const free = state.texts;
  const auto = free && state.autoWidth === true && !state.sizing;
  const degrees = state.angle === 'mixed' ? 'mixed' : Math.round(state.angle * 360) % 360;
  const form = typeof state.form === 'number' ? SHAPE_FORMS[state.form] : undefined;
  const figure = form?.figure ?? FIGURE_NONE;
  const outlined = corners && state.rectangles && state.form !== DOT_FORM;
  const rounded = corners && rounds(state);
  const slanted = outlined && figure === FIGURE_NONE;

  // Its settings are numbers: Simplified has none of them
  if (simplified) {
    return null;
  }

  return (
    <Section title="Layout">
      <Row>
        <NumberField
          label="Width"
          lead="W"
          value={state.width}
          min={1}
          max={MAX_BRICK_SIDE}
          shown={auto ? 'Auto' : undefined}
          presets={free && !state.sizing ? [{ label: 'Auto', value: 0 }] : undefined}
          {...sizingOfField('Width', state, edit)}
          set={(value) => {
            if (free && value === 0) {
              edit('autoWidth', true);
            } else {
              edit(ratio && lock ? 'widthRatio' : 'width', value);
            }
          }}
        />
        <NumberField
          label="Height"
          lead="H"
          value={state.height}
          min={1}
          max={MAX_BRICK_SIDE}
          shown={free ? 'Auto' : undefined}
          disabled={free ? "A text's height follows its lines" : undefined}
          {...(free ? {} : sizingOfField('Height', state, edit))}
          set={(value) => {
            edit(ratio && lock ? 'heightRatio' : 'height', value);
          }}
        />
        {lock ? (
          <IconButton
            label="Lock proportions"
            icon={<ICONS.ratio />}
            pressed={ratio}
            press={() => {
              setRatio(!ratio);
            }}
          />
        ) : (
          <Spacer />
        )}
      </Row>
      {state.child && <BoundRows child={state.child} edit={edit} />}
      <Row>
        <NumberField
          label="X"
          lead="X"
          value={state.x}
          min={-1_000_000_000}
          max={1_000_000_000}
          set={(value) => {
            edit('x', value);
          }}
        />
        <NumberField
          label="Y"
          lead="Y"
          value={state.y}
          min={-1_000_000_000}
          max={1_000_000_000}
          set={(value) => {
            edit('y', value);
          }}
        />
        {state.absolute === undefined ? (
          <Spacer />
        ) : (
          <IconButton
            label="Absolute position"
            icon={<ICONS.absolute />}
            pressed={state.absolute === true}
            press={() => {
              edit('absolute', state.absolute !== true);
            }}
          />
        )}
      </Row>
      {state.child && <ChildRows child={state.child} edit={edit} />}
      {(turns || rounded || original) && (
        <Row>
          {turns && (
            <NumberField
              label="Angle"
              lead={<ICONS.angle />}
              value={degrees}
              unit="°"
              min={-360}
              max={360}
              set={(value) => {
                edit('angle', (((value % 360) + 360) % 360) / 360);
              }}
            />
          )}
          {rounded && (
            <NumberField
              label="Corners"
              lead={<ICONS.corners />}
              value={state.radius}
              min={0}
              max={PILL_RADIUS}
              presets={CORNERS.map(({ label, value }) => ({ label, value: value ?? 0 }))}
              set={(value) => {
                edit('lookCorners', value);
              }}
            />
          )}
          {original && (
            <button
              type="button"
              className="insp-field insp-button-field"
              aria-label="Original proportions"
              title="Original proportions"
              onClick={original}
            >
              <span className="insp-lead" aria-hidden="true">
                <ICONS.original />
              </span>
              Original
            </button>
          )}
          {turns ? (
            <IconButton
              label="Turn a quarter right"
              icon={<ICONS.turn />}
              press={() => {
                edit('turnBy', 0.25);
              }}
            />
          ) : state.clip !== undefined ? (
            <IconButton
              label="Clip content"
              icon={<ICONS.clip />}
              pressed={state.clip === true}
              press={() => {
                edit('clip', state.clip !== true);
              }}
            />
          ) : (
            <Spacer />
          )}
        </Row>
      )}
      {rounded && (
        <Row>
          <CornerChoices state={state} edit={edit} />
          <Spacer />
        </Row>
      )}
      {slanted && (
        <Row>
          <NumberField
            label="Slant"
            lead={<ICONS.slant />}
            value={state.slant}
            unit=" %"
            min={-MAX_SLANT}
            max={MAX_SLANT}
            presets={percents(SLANTS)}
            set={(value) => {
              edit('lookSlant', value);
            }}
          />
          <NumberField
            label="Points"
            lead={<ICONS.points />}
            value={state.points}
            unit=" %"
            min={0}
            max={MAX_POINTS}
            presets={percents(POINTS)}
            set={(value) => {
              edit('lookPoints', value);
            }}
          />
          <Spacer />
        </Row>
      )}
    </Section>
  );
}

/**
 * FillSection
 *
 * Args:    state, edit: the panel's; dots: the theme's fills as dots above the row (a note's);
 *          onPicture: a picture's file chosen to fill the boxes, where they take one
 * Returns: the fill's row (swatch, hex, opacity) and its −, which makes it see-through (opacity
 *          0), + giving it back; a body with no opacity keeps its row alone. Under the colours of
 *          its swatch, "Picture…" (docs/specs/shadow-and-image-fill.md); once there is one, its
 *          row over the colour's, which shows around it when it is contained. In Simplified, its
 *          colours as swatches, − in the title
 */
export function FillSection({
  state,
  edit,
  dots = false,
  onPicture,
}: {
  state: InspectorState;
  edit: Edit;
  dots?: boolean;
  onPicture?: ((file: File) => void) | undefined;
}): ReactElement {
  const simplified = useSimplified();
  const opacity = state.opacity;
  const gone = opacity === 0;
  const file = useRef<HTMLInputElement>(null);
  const choosePicture = (): void => {
    file.current?.click();
  };

  return (
    <Section
      title="Fill"
      actions={
        gone ? (
          <IconButton
            label="Add a fill"
            icon={<PlusIcon />}
            press={() => {
              edit('lookOpacity', 100);
            }}
          />
        ) : simplified && opacity !== undefined ? (
          <IconButton
            label="Remove the fill"
            icon={<MinusIcon />}
            press={() => {
              edit('lookOpacity', 0);
            }}
          />
        ) : undefined
      }
    >
      {simplified && !gone && (
        <Swatches
          label="Fill"
          field="fill"
          value={state.fill}
          entries={FILLS}
          palette="Fill colors"
          prefix="Fill"
          set={(paint) => {
            edit('fill', paint);
          }}
        />
      )}
      {!simplified && dots && !gone && (
        <PageColours
          row={FILL_ROW}
          field="fill"
          value={state.fill}
          onPick={(paint) => {
            edit('fill', paint);
          }}
        />
      )}
      {!simplified && dots && !gone && (
        <div role="group" aria-label="Note colours" className="insp-dots">
          {FILLS.map((entry, index) => (
            <button
              key={entry.name}
              type="button"
              aria-label={`Fill ${entry.name}`}
              aria-pressed={state.fill === index}
              title={`${entry.name[0]?.toUpperCase() ?? ''}${entry.name.slice(1)}`}
              style={{ background: entry.color }}
              onClick={() => {
                edit('fill', index);
              }}
            />
          ))}
        </div>
      )}
      {!simplified && onPicture && (
        <input
          ref={file}
          type="file"
          accept="image/*"
          hidden
          aria-label="Fill picture file"
          onChange={(event) => {
            const [chosen] = event.target.files ?? [];
            event.target.value = '';

            if (chosen) {
              onPicture(chosen);
            }
          }}
        />
      )}
      {!simplified && !gone && state.picture && (
        <PictureRow picture={state.picture} edit={edit} choose={choosePicture} />
      )}
      {!simplified && !gone && (
        <ColourRow
          label="Fill"
          field="fill"
          value={state.fill}
          entries={FILLS}
          palette="Fill colors"
          prefix="Fill"
          set={(paint) => {
            edit('fill', paint);
          }}
          more={onPicture && { label: 'Picture…', press: choosePicture }}
          opacity={
            opacity === undefined
              ? undefined
              : {
                  value: opacity,
                  set: (percent) => {
                    edit('lookOpacity', percent);
                  },
                }
          }
          remove={
            opacity === undefined
              ? undefined
              : {
                  label: 'Remove the fill',
                  press: () => {
                    edit('lookOpacity', 0);
                  },
                }
          }
        />
      )}
    </Section>
  );
}

// A box's picture (docs/specs/shadow-and-image-fill.md, item 2): its thumbnail and its fit, whose
// menu also chooses another; − gives the fill's colour back
function PictureRow({
  picture,
  edit,
  choose,
}: {
  picture: PictureState;
  edit: Edit;
  choose: () => void;
}): ReactElement {
  const fit = picture.fit === 'mixed' ? 'Mixed' : picture.fit === 1 ? 'Contain' : 'Cover';

  return (
    <Row>
      <MenuField
        label="Picture"
        value={fit}
        face={
          <>
            {picture.hash === 'mixed' ? (
              <span className="insp-swatch insp-swatch-mixed" />
            ) : (
              <img className="insp-swatch insp-picture" src={imageUrl(picture.hash, 0)} alt="" />
            )}
            <span>{fit}</span>
          </>
        }
        entries={[
          ...['Cover', 'Contain'].map((label, value) => ({
            label,
            chosen: picture.fit === value,
            choose: () => {
              edit('imageFit', value);
            },
          })),
          { label: 'Picture…', choose },
        ]}
      />
      <IconButton
        label="Remove the picture"
        icon={<MinusIcon />}
        press={() => {
          edit('imageNone', true);
        }}
      />
    </Row>
  );
}

/**
 * ShadowSection
 *
 * Args:    state, edit: the panel's
 * Returns: the shadow (docs/specs/shadow-and-image-fill.md, item 1): + alone in its title with
 *          none, which gives the Medium one; else its presets, its colour and opacity with − to
 *          take it away, then its offsets and its blur. Nothing for bricks that take none, nor in
 *          Simplified
 */
export function ShadowSection({
  state,
  edit,
}: {
  state: InspectorState;
  edit: Edit;
}): ReactElement | null {
  const shadow = state.shadow;
  const simplified = useSimplified();

  if (!shadow || simplified) {
    return null;
  }

  const rgba = shadow.color === 'mixed' ? undefined : boardPaints.rgba(COLOR_ROW, shadow.color);
  const preset = SHADOW_PRESETS.findIndex(
    ({ x, y, blur, rgba: colour }) =>
      shadow.x === x && shadow.y === y && shadow.blur === blur && rgba === colour,
  );
  const several = [shadow.x, shadow.y, shadow.blur, shadow.color].includes('mixed');
  const name = several ? 'Mixed' : (SHADOW_PRESETS[preset]?.label ?? 'Custom');

  return (
    <Section
      title="Shadow"
      actions={
        shadow.none ? (
          <IconButton
            label="Add a shadow"
            icon={<PlusIcon />}
            press={() => {
              edit('shadowPreset', FIRST_PRESET);
            }}
          />
        ) : undefined
      }
    >
      {!shadow.none && (
        <>
          <Row>
            <MenuField
              label="Shadow preset"
              value={name}
              face={<span>{name}</span>}
              entries={SHADOW_PRESETS.map(({ label }, index) => ({
                label,
                chosen: preset === index,
                choose: () => {
                  edit('shadowPreset', index);
                },
              }))}
            />
            <Spacer />
          </Row>
          <ColourRow
            label="Shadow colour"
            field="color"
            value={shadow.color}
            hex={
              rgba === undefined
                ? undefined
                : (rgba >>> 8).toString(16).padStart(6, '0').toUpperCase()
            }
            entries={COLORS}
            palette="Colours"
            prefix="Colour"
            set={(paint) => {
              edit('shadowColor', paint);
            }}
            opacity={{
              value: rgba === undefined ? 'mixed' : Math.round(((rgba & 0xff) / 255) * 100),
              set: (percent) => {
                edit('shadowOpacity', percent);
              },
            }}
            remove={{
              label: 'Remove the shadow',
              press: () => {
                edit('shadowNone', true);
              },
            }}
          />
          <Row>
            <NumberField
              label="Shadow X"
              lead="X"
              value={shadow.x}
              min={MIN_SHADOW_OFFSET}
              max={MAX_SHADOW_OFFSET}
              set={(value) => {
                edit('shadowX', value);
              }}
            />
            <NumberField
              label="Shadow Y"
              lead="Y"
              value={shadow.y}
              min={MIN_SHADOW_OFFSET}
              max={MAX_SHADOW_OFFSET}
              set={(value) => {
                edit('shadowY', value);
              }}
            />
            <NumberField
              label="Shadow blur"
              lead={<ICONS.blur />}
              value={shadow.blur}
              min={0}
              max={MAX_SHADOW_BLUR}
              set={(value) => {
                edit('shadowBlur', value);
              }}
            />
          </Row>
        </>
      )}
    </Section>
  );
}

/**
 * StrokeSection
 *
 * Args:
 *   - state, edit: the panel's
 *   - styles:  whether its style is offered (solid, dashed; dotted to come)
 *
 * Returns: the border's colour, − beside it taking the border away, its width (any half unit, its
 *          presets behind the chevron) and its style; with none, + alone in its title. Its colour is
 *          its own (docs/specs/stroke-colour.md). In Simplified, its colours as swatches and its style
 */
export function StrokeSection({
  state,
  edit,
  styles = true,
}: {
  state: InspectorState;
  edit: Edit;
  styles?: boolean;
}): ReactElement {
  const none = state.borderWidth === 0;
  const simplified = useSimplified();
  const colour: ColourProps = {
    label: 'Stroke colour',
    field: 'color',
    value: state.strokeColor,
    entries: COLORS,
    palette: 'Colours',
    prefix: 'Colour',
    set: (paint) => {
      edit('strokeColor', paint);
    },
  };
  const remove = {
    label: 'Remove the stroke',
    press: () => {
      edit('borderWidth', 0);
    },
  };

  return (
    <Section
      title="Stroke"
      actions={
        none ? (
          <IconButton
            label="Add a stroke"
            icon={<PlusIcon />}
            press={() => {
              edit('borderWidth', BORDER_HALVES[BORDER_THIN] / 2);
            }}
          />
        ) : simplified ? (
          <IconButton {...remove} icon={<MinusIcon />} />
        ) : undefined
      }
    >
      {!none && (simplified ? <Swatches {...colour} /> : <ColourRow {...colour} remove={remove} />)}
      {!none && (styles || !simplified) && (
        <Row>
          {!simplified && <BorderWidth value={state.borderWidth} edit={edit} />}
          {styles ? (
            <IconChoices
              label="Stroke style"
              value={state.dashed}
              choices={[
                { label: 'Solid', value: false, icon: <ICONS.solid /> },
                { label: 'Dashed', value: true, icon: <ICONS.dashed /> },
                { label: 'Dotted', value: undefined, icon: <ICONS.dotted /> },
              ]}
              choose={(dashed) => {
                edit('dashed', dashed);
              }}
            />
          ) : (
            <span className="insp-grow" />
          )}
        </Row>
      )}
    </Section>
  );
}

// A border's width in units, any half unit up to 12 (docs/specs/free-values.md)
function BorderWidth({ value, edit }: { value: Common<number>; edit: Edit }): ReactElement {
  return (
    <span className="insp-fixed">
      <NumberField
        label="Stroke width"
        lead={<ICONS.strokeWidth />}
        value={value}
        min={0}
        max={MAX_BORDER_HALVES / 2}
        step={0.5}
        presets={BORDER_WIDTHS.map(({ label, value: preset }) => ({
          label,
          value: (BORDER_HALVES[preset] ?? 0) / 2,
        }))}
        set={(width) => {
          edit('borderWidth', width);
        }}
      />
    </span>
  );
}

// A text's family, each name written in it, and its weight, those its family has alone
// (docs/specs/typography.md)
function FontRow({ state, edit }: { state: InspectorState; edit: Edit }): ReactElement {
  const { fontFamily: family, fontWeight: weight } = state;
  const name = family === 'mixed' ? 'Mixed' : (FONT_FAMILIES[family] ?? 'Mixed');
  const shown = family === 'mixed' ? 0 : family;
  // The weight that draws it: Caveat's 500 is its 400 (text-faces.ts)
  const drawn = weight === 'mixed' ? undefined : fontWeight(drawnFace(fontOf(shown, weight)));
  const weightName = drawn === undefined ? 'Mixed' : (WEIGHT_NAMES[drawn] ?? 'Mixed');

  return (
    <Row>
      <MenuField
        label="Font"
        value={name}
        face={
          <span style={family === 'mixed' ? undefined : { fontFamily: faceFamily(family) }}>
            {name}
          </span>
        }
        entries={FONT_FAMILIES.map((label, index) => ({
          label,
          name: `Font ${label}`,
          chosen: family === index,
          style: { fontFamily: faceFamily(index) },
          choose: () => {
            if (family !== index) {
              edit('fontFamily', index);
            }
          },
        }))}
      />
      <span className="insp-fixed">
        <MenuField
          label="Weight"
          value={weightName}
          face={<span>{weightName}</span>}
          entries={WEIGHT_NAMES.map((label, index) => ({ label, index }))
            .filter(({ index }) => fontWeight(drawnFace(fontOf(shown, index))) === index)
            .map(({ label, index }) => ({
              label,
              name: `Weight ${label}`,
              chosen: drawn === index,
              note: String(FONT_WEIGHTS[index]),
              style: { fontFamily: faceFamily(shown), fontWeight: FONT_WEIGHTS[index] },
              choose: () => {
                if (drawn !== index) {
                  edit('fontWeight', index);
                }
              },
            }))}
        />
      </span>
    </Row>
  );
}

/**
 * TextSection
 *
 * Args:    state, edit: the panel's; title: a frame's (its font, its size and colour alone)
 * Returns: the style menu (Body and the headings) and the size, the family and the weight
 *          (docs/specs/typography.md), the alignment and the lines' styles, then the line height and
 *          the text's colour. In Simplified, the style, the size, the alignment, the lines' styles and
 *          the colour, and nothing for a frame's title
 */
export function TextSection({
  state,
  edit,
  title = false,
}: {
  state: InspectorState;
  edit: Edit;
  title?: boolean;
}): ReactElement | null {
  const simplified = useSimplified();
  const code = state.textSize;
  const style =
    code === 'mixed'
      ? undefined
      : (TEXT_STYLES.find((entry) => entry.code === code && code >= BODY_SIZES.length) ??
        TEXT_STYLES[0]);
  const paint: ColourProps = {
    label: 'Text colour',
    field: 'color',
    kind: 'text',
    value: state.textColor,
    entries: TEXT_COLORS,
    palette: 'Colours',
    prefix: 'Colour',
    set: (value) => {
      edit('textColor', value);
    },
  };
  const colour = <ColourRow {...paint} />;
  const size = (
    <span className="insp-fixed insp-fixed-small">
      <NumberField
        label={title ? 'Title size' : 'Text size'}
        lead={<ICONS.textSize />}
        value={state.textPx}
        min={MIN_TEXT_PX}
        max={MAX_TEXT_UNITS}
        presets={BODY_SIZES.map((label, index) => ({ label, value: TEXT_SIZES[index] ?? 0 }))}
        set={(px) => {
          edit('textPx', px);
        }}
      />
    </span>
  );

  if (title && simplified) {
    return null;
  }

  if (title) {
    return (
      <Section title="Title">
        <FontRow state={state} edit={edit} />
        <div className="insp-row insp-row-colour">
          {size}
          {colour}
        </div>
      </Section>
    );
  }

  return (
    <Section title="Text">
      <Row>
        <TextStyleMenu state={state}>
          <MenuField
            label="Text style"
            value={style?.label ?? 'Mixed'}
            face={<span>{style?.label ?? 'Mixed'}</span>}
            entries={TEXT_STYLES.map((entry) => ({
              label: entry.label,
              name: entry.label === 'Body' ? 'Body' : `Heading ${entry.label}`,
              chosen: style === entry,
              note: String(TEXT_SIZES[entry.code]),
              choose: () => {
                if (style !== entry) {
                  edit('textSize', entry.code);
                }
              },
            }))}
          />
        </TextStyleMenu>
        {size}
      </Row>
      {!simplified && <FontRow state={state} edit={edit} />}
      <Row>
        <span className={simplified && !state.lineStyles ? 'insp-whole' : 'insp-fixed'}>
          <IconChoices
            label="Text alignment"
            value={state.align}
            choices={ALIGNS}
            choose={(align) => {
              edit('align', align);
            }}
          />
        </span>
        {state.lineStyles && (
          <IconChoices
            label="Lines"
            value={undefined}
            choices={LINE_STYLES}
            pressed={(choice) =>
              state.lineStyles?.[(choice as (typeof LINE_STYLES)[number]).style] ?? false
            }
            keepFocus
            choose={(property) => {
              edit(property, true);
            }}
          />
        )}
      </Row>
      {simplified ? (
        <Swatches {...paint} />
      ) : (
        <div className="insp-row insp-row-colour">
          <span className="insp-fixed insp-fixed-small">
            <NumberField
              label="Line height"
              lead={<ICONS.lineHeight />}
              value={state.lineHeight}
              unit=" %"
              min={MIN_LINE_HEIGHT}
              max={MAX_LINE_HEIGHT}
              auto={{ label: 'Auto', from: AUTO_LINE_HEIGHT }}
              presets={LINE_HEIGHTS}
              set={(height) => {
                edit('lineHeight', height);
              }}
            />
          </span>
          {colour}
        </div>
      )}
    </Section>
  );
}

// The alignments and spacings, named by their edges so they are not taken for the text's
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

/**
 * AlignSection
 *
 * Args:    actions: the panel's (onAlign, onDistribute)
 * Returns: Align and Distribute, first for two bricks or more, a section of one row
 */
export function AlignSection({ actions }: { actions: InspectorActions }): ReactElement {
  return (
    <Section label="Align and distribute">
      <div role="group" aria-label="Align" className="insp-row insp-align">
        {ALIGN_BUTTONS.map(({ label, edge, icon: Glyph }) => (
          <IconButton
            key={edge}
            label={label}
            icon={<Glyph />}
            press={() => {
              actions.onAlign?.(edge);
            }}
          />
        ))}
        {DISTRIBUTE_BUTTONS.map(({ label, axis, icon: Glyph }) => (
          <IconButton
            key={axis}
            label={label}
            icon={<Glyph />}
            press={() => {
              actions.onDistribute?.(axis);
            }}
          />
        ))}
      </div>
    </Section>
  );
}

// The Order menu's entries, in the design's order, with their keys
export const ORDER_ENTRIES: { command: StackCommand; label: string; keys: string }[] = [
  { command: 'front', label: 'Bring to front', keys: 'Ctrl+Shift+]' },
  { command: 'forward', label: 'Bring forward', keys: 'Ctrl+]' },
  { command: 'backward', label: 'Send backward', keys: 'Ctrl+[' },
  { command: 'back', label: 'Send to back', keys: 'Ctrl+Shift+[' },
];

/**
 * ArrangeSection
 *
 * Args:    state: what is selected; locked: whether the selection is; actions: the panel's
 * Returns: Group or Ungroup, Order (its menu), Lock, Move to new page, then Delete on the right
 */
export function ArrangeSection({
  state,
  locked,
  actions,
}: {
  state: ShownInspector;
  locked: boolean;
  actions: InspectorActions;
}): ReactElement {
  const grouping = 'grouping' in state ? state.grouping : undefined;
  const summary = 'groupSummary' in state ? state.groupSummary : undefined;
  const [ordering, setOrdering] = useState<Record<StackCommand, boolean> | undefined>(undefined);
  const [orderButton, setOrderButton] = useState<HTMLButtonElement | null>(null);

  return (
    <Section label="Arrange">
      <div role="group" aria-label="Arrange" className="insp-row insp-arrange">
        {grouping && (
          <IconButton
            label={grouping === 'group' ? 'Group' : 'Ungroup'}
            icon={grouping === 'group' ? <ICONS.group /> : <ICONS.ungroup />}
            tip={
              grouping === 'group'
                ? 'Group (Ctrl+G)'
                : `Ungroup (Ctrl+Shift+G)${summary ? `: ${summary}` : ''}`
            }
            press={() => {
              actions.onGroup?.(grouping);
            }}
          />
        )}
        <button
          ref={setOrderButton}
          type="button"
          className="insp-icon-button"
          aria-label="Order"
          title="Order"
          aria-haspopup="menu"
          aria-expanded={ordering !== undefined}
          onClick={() => {
            setOrdering(ordering ? undefined : actions.orderable());
          }}
        >
          <OrderIcon />
        </button>
        <IconButton
          label={locked ? 'Unlock (Ctrl+Shift+L)' : 'Lock (Ctrl+Shift+L)'}
          icon={<LockIcon open={locked} />}
          press={actions.onLock}
        />
        <IconButton
          label="Move to new page (Ctrl+Alt+F)"
          icon={<MoveToIcon />}
          press={actions.onMoveToPage}
        />
        <span className="insp-grow" />
        <IconButton
          label="Delete (Del)"
          icon={<DeleteIcon />}
          press={actions.onDelete}
          danger
          disabled={locked ? 'Locked: unlock it to delete it' : undefined}
        />
        {ordering && (
          <Popover
            anchor={orderButton}
            label="Order"
            role="menu"
            className="insp-menu"
            onClose={() => {
              setOrdering(undefined);
            }}
          >
            {ORDER_ENTRIES.map(({ command, label, keys }) => (
              <button
                key={command}
                type="button"
                role="menuitem"
                className="insp-menu-item"
                aria-disabled={ordering[command] ? undefined : true}
                onClick={() => {
                  if (ordering[command]) {
                    setOrdering(undefined);
                    actions.onOrder(command);
                  }
                }}
              >
                <span>{label}</span>
                <kbd className="insp-menu-note">{keys}</kbd>
              </button>
            ))}
          </Popover>
        )}
      </div>
    </Section>
  );
}

/**
 * LockedSection
 *
 * Args:    onLock: Unlock pressed
 * Returns: a locked selection's settings in place of its own (docs/specs/lock.md)
 */
export function LockedSection({ onLock }: { onLock: (() => void) | undefined }): ReactElement {
  return (
    <Section label="Locked">
      <div className="insp-row insp-locked">
        <LockIcon />
        <span>Locked</span>
        <span className="insp-grow" />
        <button type="button" className="insp-text-button" onClick={onLock}>
          Unlock
        </button>
      </div>
    </Section>
  );
}
