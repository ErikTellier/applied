// The Layout section (docs/specs/inspector-figma.md): W, H, X, Y, the angle and a quarter turn, a
// rectangle's corners, slant and points, and what a child asks of its frame's layout. The size is always
// there, the rest once used or asked for (settings.tsx).
import { useState, type ReactElement } from 'react';
import { MAX_BRICK_SIDE, SIZING_FILL, SIZING_FIXED, SIZING_HUG } from '@applied/contracts/brick';
import {
  ALIGN_END,
  ALIGN_FILL,
  ALIGN_FRAME,
  ALIGN_MIDDLE,
  ALIGN_START,
  MAX_GRID_COLUMNS,
} from '@applied/contracts/layout-more';
import { FIGURE_NONE, MAX_POINTS, MAX_SLANT, PILL_RADIUS } from '@applied/contracts/look';
import type { BrickFields } from '@applied/contracts/change';
import type { Corners } from '@applied/contracts/corners';
import { FLIP_ACROSS, FLIP_DOWN, MAX_CORNER, type StyleMore } from '@applied/contracts/style-more';
import { DOT_FORM, SHAPE_FORMS } from '../../board/inspector-edits.js';
import { OWN_SIDE } from '../../board/layout-edits.js';
import type { ChildState, Common, InspectorState } from '../../board/inspector-state.js';
import { cornersOf, type LookState } from '../../board/look-state.js';
import {
  AlignEndIcon,
  AlignMiddleIcon,
  AlignStartIcon,
  AlignStretchIcon,
} from '../action-icons.js';
import {
  IconButton,
  IconChoices,
  ICONS,
  NumberField,
  Row,
  Section,
  shownNumber,
  Spacer,
  type IconChoice,
  type MenuEntry,
} from './controls.js';
import { rounds } from './corners.js';
import { PinsRow } from './pins.js';
import { CORNER_ICONS, CornersApartIcon, FlipAcrossIcon, FlipDownIcon } from './look-icons.js';
import { eachOf, useEditEach, useRestyle, useRestyleEach } from './restyle.js';
import { useShown } from './settings.js';
import { type Edit, percents } from './shared.js';

/** A rectangle's corners as icons, presets of their radius in units (docs/specs/shape-settings.md). */
const CORNERS: readonly IconChoice<number>[] = [
  { label: 'Square', value: 0, icon: <ICONS.cornerSquare /> },
  { label: 'Default', value: 8, icon: <ICONS.cornerDefault /> },
  { label: 'Large', value: 16, icon: <ICONS.cornerLarge /> },
  { label: 'Pill', value: PILL_RADIUS, icon: <ICONS.cornerPill /> },
];

const SLANTS = [-30, -15, 0, 15, 30];

const POINTS = [0, 15, 25, 50];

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

// The bounds, under W and H: a row for the width's, one for the height's; 0 reads None
function BoundRows({
  child,
  state,
  edit,
}: {
  child: ChildState;
  state: InspectorState;
  edit: Edit;
}): ReactElement {
  const sides = { Width: state.width, Height: state.height };

  return (
    <>
      {(['Width', 'Height'] as const).map((side) => (
        <Row key={side}>
          {BOUNDS[side].map(({ property, label, icon }) => (
            <NumberField
              key={property}
              label={label}
              lead={icon}
              value={child[property]}
              min={0}
              max={MAX_BRICK_SIDE}
              auto={{ label: 'None', from: sides[side] === 'mixed' ? 0 : (sides[side] ?? 0) }}
              set={(value) => {
                edit(property, value);
              }}
            />
          ))}
          <Spacer />
        </Row>
      ))}
    </>
  );
}

// What a child asks of its frame's layout: the cells of a grid it takes, and where it lies apart from
// the others
function ChildRows({ child, edit }: { child: ChildState; edit: Edit }): ReactElement {
  const shows = useShown();

  return (
    <>
      {shows('span') && child.spanColumns !== undefined && child.spanRows !== undefined && (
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
      {shows('alignSelf') && child.align !== undefined && (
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
      value={state.looks?.apart === true ? 'mixed' : state.radius}
      choices={CORNERS}
      choose={(value) => {
        edit('lookCorners', value);
      }}
    />
  ) : null;
}

// The four corners' one radius, or 'mixed'
const oneOf = (corners: Common<Corners>): Common<number> =>
  corners !== 'mixed' && corners.every((radius) => radius === corners[0]) ? corners[0] : 'mixed';

// The corners as they lie, two a row, by their place in a look's: the top left one first, clockwise
const CORNER_ROWS = [
  [
    { label: 'Top left corner', at: 0 },
    { label: 'Top right corner', at: 1 },
  ],
  [
    { label: 'Bottom left corner', at: 3 },
    { label: 'Bottom right corner', at: 2 },
  ],
] as const;

// The corners one by one (docs/specs/inspector-looks.md, item 4)
function CornerFields({ corners }: { corners: Common<Corners> }): ReactElement {
  const restyle = useRestyle();
  const corner = (at: number) => (style: StyleMore, fields: BrickFields, radius: number) => {
    const held = Math.min(MAX_CORNER, Math.max(0, Math.round(radius)));
    const next = cornersOf(fields, style).map((one, i) => (i === at ? held : one));
    return { style: { ...style, corners: next as unknown as Corners } };
  };
  // Each brick's corner from its own radius (docs/specs/variables-and-prefabs.md, item 8)
  const eachCorner = (at: number) => (of: (own: number) => number) => {
    restyle((style, fields) => {
      const radius = of(cornersOf(fields, style)[at] ?? 0);
      return Number.isFinite(radius) ? corner(at)(style, fields, radius) : undefined;
    });
  };

  return (
    <>
      {CORNER_ROWS.map((row) => (
        <Row key={row[0].at}>
          {row.map(({ label, at }) => (
            <NumberField
              key={at}
              label={label}
              lead={CORNER_ICONS[at]}
              value={corners === 'mixed' ? 'mixed' : corners[at]}
              min={0}
              max={MAX_CORNER}
              set={(radius) => {
                restyle((style, fields) => corner(at)(style, fields, radius));
              }}
              each={eachCorner(at)}
            />
          ))}
          <Spacer />
        </Row>
      ))}
    </>
  );
}

// What applies to the whole object (docs/specs/inspector-looks.md, items 6 and 8): its opacity, with
// what it holds, and its flips
function WholeRow({ looks }: { looks: LookState }): ReactElement | null {
  const shows = useShown();
  const restyle = useRestyle();
  const opacityEach = useRestyleEach(
    (style) => style.opacity ?? 100,
    (style, _fields, percent) => ({
      style: { ...style, opacity: Math.min(100, Math.max(0, Math.round(percent))) },
    }),
  );
  const { opacity } = looks;
  const flip = shows('flip') ? looks.flip : undefined;

  if (!shows('opacity') && flip === undefined) {
    return null;
  }

  return (
    <Row>
      {shows('opacity') && (
        <NumberField
          label="Opacity"
          lead={<ICONS.opacity />}
          value={opacity}
          unit=" %"
          min={0}
          max={100}
          presets={percents([100, 75, 50, 25])}
          set={(percent) => {
            restyle((style) => ({ style: { ...style, opacity: percent } }));
          }}
          each={opacityEach}
        />
      )}
      <span className="insp-whole">
        {(flip === undefined ? [] : FLIPS).map(({ label, value, icon }) => (
          <IconButton
            key={value}
            label={label}
            icon={icon}
            pressed={flip !== 'mixed' && ((flip ?? 0) & value) !== 0}
            press={() => {
              restyle((style) => ({ style: { ...style, flip: (style.flip ?? 0) ^ value } }));
            }}
          />
        ))}
      </span>
      <Spacer />
    </Row>
  );
}

const FLIPS = [
  { label: 'Flip left to right', value: FLIP_ACROSS, icon: <FlipAcrossIcon /> },
  { label: 'Flip top to bottom', value: FLIP_DOWN, icon: <FlipDownIcon /> },
];

/**
 * LayoutSection
 *
 * Args:
 *   - state, edit: the panel's
 *   - lock:        whether the ratio lock is offered (not for a free text)
 *   - turns:       whether the bricks turn (a frame does not): the angle's row
 *   - corners:     whether a rectangle's corners, slant and points, or a frame's corners, are
 *                  offered here
 *
 * Returns: W and H (a free text's H reading Auto, its W Auto when it follows its text), the ratio
 *          lock, X and Y (a layout's child's and frame's W and H with how they are sized, and
 *          its menu: docs/specs/frame-sizing.md; the bounds set there under them, then the cells it
 *          takes and its own alignment: docs/specs/layouts-without-limits.md, step 4); the pins of
 *          a child no layout places (docs/specs/inspector-looks.md, item 18); the angle and a quarter turn; a rectangle's
 *          corners as a field, then its slant and points; beside a frame's corners,
 *          whether it clips what it holds (docs/specs/layouts-without-limits.md, item 12); the
 *          corners one by one behind a button, the whole object's opacity and its flips
 *          (docs/specs/inspector-looks.md). W and H alone are always shown, the rest as useShown says
 */
export function LayoutSection({
  state,
  edit,
  lock = true,
  turns = true,
  corners = false,
}: {
  state: InspectorState;
  edit: Edit;
  lock?: boolean;
  turns?: boolean;
  corners?: boolean;
}): ReactElement {
  // The lock's own state, its default by kind (a picture and an icon keep their ratio)
  const [ratio, setRatio] = useState(state.ratio);
  const editEach = useEditEach();
  const shows = useShown();
  const { looks } = state;
  // Opened by its button, and from the start for corners set one by one
  const [byCorner, setByCorner] = useState<boolean | undefined>(undefined);
  const apart = byCorner ?? looks?.apart === true;
  const free = state.texts;
  const auto = free && state.autoWidth === true && !state.sizing;
  const degrees = state.angle === 'mixed' ? 'mixed' : Math.round(state.angle * 360) % 360;
  const form = typeof state.form === 'number' ? SHAPE_FORMS[state.form] : undefined;
  const figure = form?.figure ?? FIGURE_NONE;
  const outlined = corners && state.rectangles && state.form !== DOT_FORM;
  const rounded = shows('radius') && corners && rounds(state);
  const slanted = shows('slant') && outlined && figure === FIGURE_NONE;
  const angled = shows('angle') && turns;
  const clips = shows('clip') && !turns && state.clip !== undefined;

  return (
    <Section title="Layout">
      <Row>
        <NumberField
          label="Width"
          lead="W"
          link="width"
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
          each={eachOf(editEach, ratio && lock ? 'widthRatio' : 'width')}
        />
        <NumberField
          label="Height"
          lead="H"
          link="height"
          value={state.height}
          min={1}
          max={MAX_BRICK_SIDE}
          shown={free ? 'Auto' : undefined}
          disabled={free ? "A text's height follows its lines" : undefined}
          {...(free ? {} : sizingOfField('Height', state, edit))}
          set={(value) => {
            edit(ratio && lock ? 'heightRatio' : 'height', value);
          }}
          each={eachOf(editEach, ratio && lock ? 'heightRatio' : 'height')}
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
      {shows('bounds') && state.child && (
        <BoundRows child={state.child} state={state} edit={edit} />
      )}
      {shows('position') && (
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
            each={eachOf(editEach, 'x')}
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
            each={eachOf(editEach, 'y')}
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
      )}
      {state.child && <ChildRows child={state.child} edit={edit} />}
      {shows('pins') && state.pinAcross !== undefined && state.pinDown !== undefined && (
        <PinsRow across={state.pinAcross} down={state.pinDown} edit={edit} />
      )}
      {(angled || rounded || clips) && (
        <Row>
          {angled && (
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
              each={
                editEach &&
                ((of) => {
                  editEach('angle', (turn) => (((of(turn * 360) % 360) + 360) % 360) / 360);
                })
              }
            />
          )}
          {rounded && (
            <NumberField
              label="Corners"
              lead={<ICONS.corners />}
              link="corners"
              value={looks?.apart === true && looks.corners ? oneOf(looks.corners) : state.radius}
              min={0}
              max={PILL_RADIUS}
              presets={CORNERS.map(({ label, value }) => ({ label, value: value ?? 0 }))}
              set={(value) => {
                edit('lookCorners', value);
              }}
              each={eachOf(editEach, 'lookCorners')}
            />
          )}
          {!angled && !rounded && <span className="insp-grow" />}
          {angled ? (
            <IconButton
              label="Turn a quarter right"
              icon={<ICONS.turn />}
              press={() => {
                edit('turnBy', 0.25);
              }}
            />
          ) : clips ? (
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
      {rounded && looks?.corners && (
        <Row>
          <span className="insp-grow" />
          <IconButton
            label="Corners one by one"
            icon={<CornersApartIcon />}
            pressed={apart}
            press={() => {
              setByCorner(!apart);
            }}
          />
        </Row>
      )}
      {rounded && apart && looks?.corners && <CornerFields corners={looks.corners} />}
      {looks && <WholeRow looks={looks} />}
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
