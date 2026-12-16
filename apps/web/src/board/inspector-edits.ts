// The changes of the inspector's presses (docs/specs/inspector.md, Key functionality 2 to 7):
// one `update` per brick selected whose value differs, none for the others; a larger text size
// growing the height its text needs; a free text's size fitting its box to its text, its fill,
// border and shape left as they are (docs/specs/free-text.md); a stroke's width and kind set in its
// points' header, the rest of it left as it is (docs/specs/pencil.md); an angle set on each brick
// but a frame, or the set turned a quarter about its centre (docs/specs/rotation.md); a duplicate 20 units right and down, one `create` per brick,
// in drawing order, within the board's extent. Pure functions: the engine applies what they give.
import {
  DEFAULT_LAYOUT,
  GRAPH_GAPS,
  isGraphMode,
  isLayout,
  LAYOUT_GAPS,
  LAYOUT_GRID,
  LAYOUT_NONE,
  LAYOUT_PADDINGS,
  layoutGap,
  layoutPadding,
  MAX_FREE_SPACING,
  NO_LAYOUT,
  packLayout,
  type Sizes,
  storedSizes,
  unpackLayout,
  type Layout,
} from '@applied/contracts/layout';
import { ARROW_THICK, ARROW_THIN } from '@applied/contracts/arrow';
import {
  borderHalves,
  borderOfWidth,
  BORDER_NONE,
  fontFamily,
  fontOf,
  fontWeight,
  hasStrokeColor,
  isLineHeight,
  textOfSize,
  MAX_BORDER_HALVES,
  MAX_BRICK_SIDE,
  TEXT_SIZES,
  textSizeCode,
  textUnits,
  ORDER_TOP,
  SHAPE_CARD,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_STROKE,
  SHAPE_TEXT,
  SIZING_FILL,
  SIZING_FIXED,
  SIZING_HUG,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  minSideOf,
  CORNERS_PILL,
  DEFAULT_LOOK,
  freeLookOf,
  frameRadius,
  lookRule,
  NO_LOOK,
  packFreeLook,
  packLook,
  PILL_RADIUS,
  FIGURE_NONE,
  FIGURE_ARROW,
  FIGURE_CALLOUT,
  FIGURE_CLOUD,
  FIGURE_CROSS,
  FIGURE_CYLINDER,
  FIGURE_DOCUMENT,
  FIGURE_STAR,
  FIGURE_TRIANGLE,
  type FreeLook,
  type Look,
} from '@applied/contracts/look';
import { lineColorOf } from './gpu-layout.js';
import { extentAt } from './insides.js';
import { toBase64, withLook } from '@applied/contracts/stroke';
import { arrowCopies, copiedArrows, type PickedArrow } from './arrow-copies.js';
import {
  arrowDashOf,
  arrowTarget,
  arrowTextPxOf,
  arrowWidthOf,
  LINE_DOTTED,
  strokeWidth,
  type PageArrow,
} from './arrows.js';
import type { ArrowEdit, BrickEdit } from './board-editor.js';
import { alongOf, inLayout, type LayoutParent, offersSize, shownSizes } from './layouts.js';
import { normalAngle, turnedAbout, turnedBox } from './rotation.js';
import { target } from './selection.js';
import type { PictureProperty, ShadowProperty } from './shadow-edits.js';
import { pointsOf } from './stroke-shape.js';
import { fitBox, fitFreeText, textHeight, type Measure } from './text-layout.js';
import {
  CLICK_HEIGHT,
  CLICK_WIDTH,
  DIAMOND_CLICK_HEIGHT,
  DIAMOND_CLICK_WIDTH,
  ELLIPSE_CLICK_HEIGHT,
  ELLIPSE_CLICK_WIDTH,
  NOTE_CLICK_SIDE,
} from './creation.js';
import { LINE_STYLES, linesOf, stylesOf, toggleAll, type LineStyle } from './rich-edits.js';

/** How far a copy lies from its brick, right and down, in board units: a step of the dots. */
export const DUPLICATE_OFFSET = 20;

/** A brick selected: its key and its fields. */
export interface Picked {
  key: string;
  fields: BrickFields;
}

/** The bricks' properties the inspector sets ('color' sets the arrows selected with them too;
 * 'strokeWidth' and 'strokeKind' a stroke's width and kind, docs/specs/pencil.md; 'borderWidth'
 * the border's width in units, any half unit from 0 to 12, and 'textPx' the text's size in units,
 * 8 to 512, docs/specs/layouts-without-limits.md; 'color' a brick whole, its border with its text,
 * 'strokeColor' its border alone and 'textColor' its text alone, docs/specs/stroke-colour.md). */
export type BrickProperty =
  | 'fill'
  | 'color'
  | 'strokeColor'
  | 'textColor'
  | 'border'
  | 'borderWidth'
  | 'dashed'
  | 'textSize'
  | 'textPx'
  | 'align'
  | 'shape'
  | 'strokeWidth'
  | 'strokeKind'
  | 'angle'
  | 'turnBy';

// The properties a free text does not have: it keeps them at none (docs/specs/free-text.md)
const NOT_FOR_FREE_TEXT: readonly BrickProperty[] = [
  'fill',
  'border',
  'borderWidth',
  'dashed',
  'shape',
];

// The properties a stroke alone has, its colour aside (docs/specs/pencil.md)
const FOR_STROKES: readonly BrickProperty[] = ['strokeWidth', 'strokeKind'];

// A brick's text size code: its own size, or its preset's index (docs/specs/free-values.md)
const codeOf = (fields: BrickFields): number => textSizeCode(fields.textSize, fields.textPx);

/** The properties the inspector sets: the bricks', then the arrows' ('autoRoute' forgets the
 * bends of a route shaped by hand, docs/specs/arrow-shaping.md; 'route' turns an arrow Elbow,
 * Straight or Curved and forgets its bends, 'swapHeads' exchanges its start's head and its end's,
 * docs/specs/arrow-heads-and-curves.md). */
export type InspectorProperty =
  | BrickProperty
  | LayoutProperty
  | LookProperty
  | 'arrowWidth'
  | 'arrowDashed'
  | 'startHead'
  | 'endHead'
  | 'swapHeads'
  | 'route'
  | 'autoRoute'
  | 'arrowTextPx'
  | 'follows'
  | 'form'
  | 'absolute'
  | 'clip'
  | FontProperty
  | BoxProperty
  | SizeProperty
  | ShadowProperty
  | PictureProperty
  | LineProperty;

/** A line style the Lines row toggles (docs/specs/rich-text.md, item 5): 'line' and the style. */
export type LineProperty = `line${Capitalize<LineStyle>}`;

/**
 * lineStyleOf
 *
 * Args:    property: an inspector's property
 * Returns: the line style it toggles, undefined for another property
 */
export function lineStyleOf(property: InspectorProperty): LineStyle | undefined {
  const style = property.startsWith('line') ? property.slice(4).toLowerCase() : '';
  return (LINE_STYLES as readonly string[]).includes(style) ? (style as LineStyle) : undefined;
}

// The shapes with no text to style
const TEXTLESS: ReadonlySet<number> = new Set([SHAPE_STROKE, SHAPE_IMAGE, SHAPE_ICON]);

/**
 * lineEdits
 *
 * Args:    bricks: the bricks selected; style: the line style; measure: the font's widths
 * Returns: the changes that set the style on every line of every brick's text (taken away when
 *          every line has it), each brick made rich and grown to fit its text as typing grows it
 *          (docs/specs/rich-text.md, item 5); none for a brick with no text
 */
export function lineEdits(
  bricks: readonly Picked[],
  style: LineStyle,
  measure: Measure | undefined,
): BrickEdit[] {
  const styled = bricks.filter(
    ({ fields }) => !TEXTLESS.has(fields.shape) && fields.text.trim() !== '',
  );
  const on = !stylesOf(styled.flatMap(({ fields }) => linesOf(fields)))[style];
  const changes: BrickEdit[] = [];

  for (const { key, fields } of styled) {
    // A frame's title is one line (docs/specs/frames.md)
    const text = toggleAll(fields.text, style, on);
    const change: Partial<BrickFields> = {};

    if (text !== fields.text) {
      change.text = text;
    }

    if (fields.rich !== true) {
      change.rich = true;
    }

    if (Object.keys(change).length === 0) {
      continue;
    }

    if (measure && fields.shape === SHAPE_TEXT) {
      const box = fitFreeText(
        text,
        codeOf(fields),
        fields.width,
        fields.handSized,
        measure,
        true,
        fields.font ?? 0,
        fields.lineHeight ?? 0,
      );
      change.width = box.width;
      change.height = box.height;
    } else if (measure && !fields.handSized && fields.shape !== SHAPE_FRAME) {
      const box = fitBox(
        text,
        codeOf(fields),
        fields.width,
        fields.height,
        measure,
        fields.shape,
        true,
        fields.look ?? 0,
        fields.font ?? 0,
        fields.lineHeight ?? 0,
      );

      if (box.width > fields.width) {
        change.width = box.width;
      }

      if (box.height > fields.height) {
        change.height = box.height;
      }
    }

    changes.push({ op: 'update', id: target(key), fields: change });
  }

  return changes;
}

/** A text's font settings (docs/specs/typography.md): its family and its weight, indexes in
 * FONT_FAMILIES and FONT_WEIGHTS, and its line height in percent of its size, 0 for Auto. */
export type FontProperty = 'fontFamily' | 'fontWeight' | 'lineHeight';

/**
 * isFontProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is one of a text's font settings
 */
export function isFontProperty(property: InspectorProperty): property is FontProperty {
  return property === 'fontFamily' || property === 'fontWeight' || property === 'lineHeight';
}

/**
 * fontEdits
 *
 * Args:    bricks: the bricks selected; property: a font setting; value: its value; measure: the font's
 *          widths, once loaded
 * Returns: one `update` per brick whose text takes it and changes (a frame's title, one line, takes no
 *          line height): a free text hugs its text again; a box that follows its text grows to hold
 *          it, and shrinks with it when it was as tall as its text needed, down to a new box's height
 */
export function fontEdits(
  bricks: readonly Picked[],
  property: FontProperty,
  value: number,
  measure: Measure | undefined,
): BrickEdit[] {
  const changes: BrickEdit[] = [];

  for (const { key, fields } of bricks) {
    const before = fields.font ?? 0;
    const font =
      property === 'fontFamily'
        ? fontOf(value, fontWeight(before))
        : property === 'fontWeight'
          ? fontOf(fontFamily(before), value)
          : before;
    const line = property === 'lineHeight' ? value : (fields.lineHeight ?? 0);
    const frame = fields.shape === SHAPE_FRAME;

    if (
      TEXTLESS.has(fields.shape) ||
      fields.shape === SHAPE_CARD ||
      fields.locked ||
      !isLineHeight(line) ||
      (font === before && line === (fields.lineHeight ?? 0)) ||
      (frame && property === 'lineHeight')
    ) {
      continue;
    }

    const change: Partial<BrickFields> =
      property === 'lineHeight' ? { lineHeight: line } : { font };
    const code = codeOf(fields);
    const rich = fields.rich === true;
    const look = fields.look ?? 0;

    if (measure && fields.shape === SHAPE_TEXT) {
      const box = fitFreeText(
        fields.text,
        code,
        fields.width,
        fields.handSized,
        measure,
        rich,
        font,
        line,
      );
      change.width = box.width;
      change.height = box.height;
    } else if (measure && !fields.handSized && !frame) {
      const { text, width, height, shape } = fields;
      const needed = textHeight(
        text,
        code,
        width,
        measure,
        shape,
        rich,
        look,
        before,
        fields.lineHeight ?? 0,
      );
      // As tall as its text needed: it may shrink with it, not below a new box's height
      const made = shape === SHAPE_NOTE ? NOTE_CLICK_SIDE : (CLICK_SIZES[shape]?.height ?? height);
      const least = height === needed ? Math.min(height, made) : height;
      const box = fitBox(text, code, width, least, measure, shape, rich, look, font, line);

      if (box.width > width) {
        change.width = box.width;
      }

      if (box.height !== height) {
        change.height = box.height;
      }
    }

    changes.push({ op: 'update', id: target(key), fields: change });
  }

  return changes;
}

/** A brick's look settings the inspector sets (docs/specs/shape-settings.md, item 8): a
 * rectangle's corners' radius in units (PILL_RADIUS for a pill), its slant and points in percents
 * of the height, a body's fill opacity in percents (docs/specs/free-values.md). The outlines as a
 * whole are choices of the Shape place (SHAPE_FORMS, 'form'). */
export type LookProperty = 'lookCorners' | 'lookSlant' | 'lookPoints' | 'lookOpacity';

const LOOK_FIELDS: Record<LookProperty, keyof FreeLook> = {
  lookCorners: 'radius',
  lookSlant: 'slant',
  lookPoints: 'points',
  lookOpacity: 'opacity',
};

/** A choice of the Shape place (docs/specs/inspector-per-element.md, items 2 and 3): its name,
 * and the shape it turns a box into, with the outline it gives a rectangle (the default one for
 * an ellipse or a diamond), or its figure (docs/specs/more-shapes.md). */
export interface ShapeForm {
  name: string;
  shape: number;
  look: Look;
  figure?: number;
}

/** The Shape place's choices, in its order: the three shapes, then the outlines a rectangle takes
 * (docs/specs/shape-settings.md, item 8) and Dot, then the figures (docs/specs/more-shapes.md). */
export const SHAPE_FORMS: readonly ShapeForm[] = [
  { name: 'Rectangle', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK },
  { name: 'Ellipse', shape: SHAPE_ELLIPSE, look: DEFAULT_LOOK },
  { name: 'Diamond', shape: SHAPE_DIAMOND, look: DEFAULT_LOOK },
  { name: 'Terminal', shape: SHAPE_RECTANGLE, look: { ...DEFAULT_LOOK, corners: CORNERS_PILL } },
  { name: 'Input / output', shape: SHAPE_RECTANGLE, look: { ...DEFAULT_LOOK, slant: 1 } },
  { name: 'Preparation', shape: SHAPE_RECTANGLE, look: { ...DEFAULT_LOOK, points: 2 } },
  { name: 'Dot', shape: SHAPE_RECTANGLE, look: { ...DEFAULT_LOOK, corners: CORNERS_PILL } },
  // The figures (docs/specs/more-shapes.md), their corners rounded by the radius they keep
  { name: 'Triangle', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK, figure: FIGURE_TRIANGLE },
  { name: 'Star', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK, figure: FIGURE_STAR },
  { name: 'Cross', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK, figure: FIGURE_CROSS },
  { name: 'Arrow', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK, figure: FIGURE_ARROW },
  { name: 'Callout', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK, figure: FIGURE_CALLOUT },
  { name: 'Document', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK, figure: FIGURE_DOCUMENT },
  { name: 'Cylinder', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK, figure: FIGURE_CYLINDER },
  { name: 'Cloud', shape: SHAPE_RECTANGLE, look: DEFAULT_LOOK, figure: FIGURE_CLOUD },
];

/** The Dot's index in SHAPE_FORMS, and the side it brings its brick to about its centre. */
export const DOT_FORM = 6;
export const DOT_SIDE = 16;

// The shapes the Shape place turns into one another; a note, a free text, a frame keep theirs
const BOXES: ReadonlySet<number> = new Set([SHAPE_RECTANGLE, SHAPE_ELLIPSE, SHAPE_DIAMOND]);

// The size a brick leaving a dot takes: a click's, of its new shape (creation.ts)
const CLICK_SIZES: Readonly<Record<number, { width: number; height: number }>> = {
  [SHAPE_RECTANGLE]: { width: CLICK_WIDTH, height: CLICK_HEIGHT },
  [SHAPE_ELLIPSE]: { width: ELLIPSE_CLICK_WIDTH, height: ELLIPSE_CLICK_HEIGHT },
  [SHAPE_DIAMOND]: { width: DIAMOND_CLICK_WIDTH, height: DIAMOND_CLICK_HEIGHT },
};

// Whether a brick is a dot: a pill of DOT_SIDE a side
const isDot = (fields: Pick<BrickFields, 'shape' | 'look' | 'width' | 'height'>): boolean =>
  fields.shape === SHAPE_RECTANGLE &&
  freeLookOf(fields.look ?? NO_LOOK).radius === PILL_RADIUS &&
  fields.width === DOT_SIDE &&
  fields.height === DOT_SIDE;

/**
 * formOf
 *
 * Args:    fields: a brick's shape, look and size
 * Returns: its choice in SHAPE_FORMS, the Dot for a dot; -1 for a brick that is no box, or a
 *          rectangle whose outline is its own (none pressed)
 */
export function formOf(fields: Pick<BrickFields, 'shape' | 'look' | 'width' | 'height'>): number {
  if (!BOXES.has(fields.shape)) {
    return -1;
  }

  if (isDot(fields)) {
    return DOT_FORM;
  }

  const now = freeLookOf(fields.look ?? NO_LOOK);

  const figure = now.figure ?? FIGURE_NONE;

  return SHAPE_FORMS.findIndex((form, index) => {
    const outline = freeLookOf(packLook(form.look));

    // A figure is its choice whatever its corners (docs/specs/more-shapes.md)
    if (figure !== FIGURE_NONE || form.figure !== undefined) {
      return form.shape === fields.shape && form.figure === figure;
    }

    return (
      index !== DOT_FORM &&
      form.shape === fields.shape &&
      (fields.shape !== SHAPE_RECTANGLE ||
        (outline.radius === now.radius &&
          outline.slant === now.slant &&
          outline.points === now.points))
    );
  });
}

/**
 * formEdits
 *
 * Args:    bricks: the bricks selected; index: a choice in SHAPE_FORMS; measure: the font's
 *          widths, once loaded
 * Returns: one `update` per box that changes: its shape and outline together, its fill's opacity
 *          kept. The Dot brings it to DOT_SIDE a side about its centre, and any other choice on a
 *          dot gives it back a click's size of its new shape, so the Dot is never a dead end
 *          (docs/specs/inspector-per-element.md, item 3); a new shape grows a box that follows
 *          its text to hold it. Notes, free texts, frames and the rest are left as they are.
 */
export function formEdits(
  bricks: readonly Picked[],
  index: number,
  measure: Measure | undefined,
): BrickEdit[] {
  const form = SHAPE_FORMS[index];
  const changes: BrickEdit[] = [];

  if (form === undefined) {
    return changes;
  }

  for (const { key, fields } of bricks) {
    if (!BOXES.has(fields.shape)) {
      continue;
    }

    const now = fields.look ?? NO_LOOK;
    const look = packFreeLook({
      ...freeLookOf(packLook(form.look)),
      opacity: freeLookOf(now).opacity,
      ...(form.figure === undefined ? {} : { figure: form.figure }),
    });
    const change: Partial<BrickFields> = {};

    if (form.shape !== fields.shape) {
      change.shape = form.shape;
    }

    if (look !== now && lookRule(form.shape, look) === undefined) {
      change.look = look;
    }

    const size =
      index === DOT_FORM
        ? { width: DOT_SIDE, height: DOT_SIDE }
        : isDot(fields)
          ? CLICK_SIZES[form.shape]
          : undefined;

    if (size !== undefined) {
      if (size.width !== fields.width || size.height !== fields.height) {
        change.x = Math.round(fields.x + fields.width / 2 - size.width / 2);
        change.y = Math.round(fields.y + fields.height / 2 - size.height / 2);
        change.width = size.width;
        change.height = size.height;
      }
    } else if (
      (change.shape !== undefined || change.look !== undefined) &&
      !fields.handSized &&
      measure
    ) {
      // A diamond's or a figure's text box is smaller: a box that follows its text grows to hold it
      const box = fitBox(
        fields.text,
        codeOf(fields),
        fields.width,
        fields.height,
        measure,
        form.shape,
        fields.rich === true,
        change.look ?? now,
        fields.font ?? 0,
        fields.lineHeight ?? 0,
      );

      if (box.width > fields.width) {
        change.width = box.width;
      }

      if (box.height > fields.height) {
        change.height = box.height;
      }
    }

    if (Object.keys(change).length > 0) {
      changes.push({ op: 'update', id: target(key), fields: change });
    }
  }

  return changes;
}

/**
 * isLookProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is a brick's look setting
 */
export function isLookProperty(property: InspectorProperty): property is LookProperty {
  return property in LOOK_FIELDS;
}

/**
 * lookEdits
 *
 * Args:    bricks: the bricks selected; property: a look setting; value: its value
 * Returns: one `update` per brick whose look changes and takes that setting (lookRule: the
 *          outline on a rectangle, the corners on a frame too, the opacity on a body)
 */
export function lookEdits(
  bricks: readonly Picked[],
  property: LookProperty,
  value: number,
): BrickEdit[] {
  const changes: BrickEdit[] = [];

  for (const { key, fields } of bricks) {
    const now = fields.look ?? NO_LOOK;
    // A frame's corners are kept as its look counts them (frameRadius)
    const given =
      property === 'lookCorners' && fields.shape === SHAPE_FRAME ? frameRadius(value) : value;
    const packed = packFreeLook({ ...freeLookOf(now), [LOOK_FIELDS[property]]: given });

    if (lookRule(fields.shape, packed) !== undefined || packed === now) {
      continue;
    }

    changes.push({ op: 'update', id: target(key), fields: { look: packed } });
  }

  return changes;
}

/** The Layout section's settings (docs/specs/inspector-figma.md, item 2): the top-left corner
 * and the size in units; 'widthRatio' and 'heightRatio' set a side keeping the ratio (the lock
 * pressed); 'autoWidth' gives a free text's width back to its text. */
export type BoxProperty =
  'x' | 'y' | 'width' | 'height' | 'widthRatio' | 'heightRatio' | 'autoWidth';

const BOX_PROPERTIES: ReadonlySet<string> = new Set([
  'x',
  'y',
  'width',
  'height',
  'widthRatio',
  'heightRatio',
  'autoWidth',
]);

/**
 * isBoxProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is one of the Layout section's
 */
export function isBoxProperty(property: InspectorProperty): property is BoxProperty {
  return BOX_PROPERTIES.has(property);
}

/**
 * leastSideOf
 *
 * Args:    shape: a brick's
 * Returns: the smallest side a typed size gives it (docs/specs/layouts-without-limits.md)
 */
export function leastSideOf(shape: number): number {
  return minSideOf(shape);
}

/**
 * boxShifts
 *
 * Args:    bricks: the bricks selected; property: 'x' or 'y'; value: the place typed, in units
 * Returns: each brick's own move to that place (each moves, not the group, as Figma's do), for
 *          the selection to apply as a drag does (its frames' contents and arrows following);
 *          none for a stroke, a locked brick or one already there
 */
export function boxShifts(
  bricks: readonly Picked[],
  property: 'x' | 'y',
  value: number,
): { keys: string[]; dx: number; dy: number }[] {
  const place = Math.round(value);

  return bricks
    .filter(({ fields }) => fields.shape !== SHAPE_STROKE && !fields.locked)
    .map(({ key, fields }) => ({
      keys: [key],
      dx: property === 'x' ? place - fields.x : 0,
      dy: property === 'y' ? place - fields.y : 0,
    }))
    .filter((shift) => shift.dx !== 0 || shift.dy !== 0);
}

/**
 * layoutBoxEdits
 *
 * Args:
 *   - bricks:   the bricks selected
 *   - property: a Layout setting
 *   - value:    the value typed, in units
 *   - measure:  the font's widths, once loaded (a free text's height follows its width then)
 *   - parentOf: the layout frame a brick is a child of: a side it hugs or fills becomes Fixed once
 *               typed (docs/specs/frame-sizing.md, item 4)
 *
 * Returns: one `update` per brick it changes: 'x' and 'y' place each brick's top-left corner;
 *          'width' and 'height' its size, within the brick's least side and MAX_BRICK_SIDE, sized
 *          by hand from then on as a resize by a handle makes it, the other side kept in ratio for
 *          'widthRatio', 'heightRatio' and an icon (always square); a free text's height follows
 *          its width (it cannot be set), and 'autoWidth' fits its width to its text again. None
 *          for a stroke (no Layout section) nor a locked brick.
 */
export function layoutBoxEdits(
  bricks: readonly Picked[],
  property: BoxProperty,
  value: number,
  measure: Measure | undefined,
  parentOf: (key: string) => LayoutParent | undefined = () => undefined,
): BrickEdit[] {
  const changes: BrickEdit[] = [];

  for (const { key, fields } of bricks) {
    if (fields.shape === SHAPE_STROKE || fields.locked) {
      continue;
    }

    const free = fields.shape === SHAPE_TEXT;
    const rich = fields.rich === true;

    if (property === 'x' || property === 'y') {
      const place = Math.round(value);

      if (fields[property] !== place) {
        changes.push({ op: 'update', id: target(key), fields: { [property]: place } });
      }

      continue;
    }

    if (property === 'autoWidth') {
      if (free && fields.handSized && measure) {
        const box = fitFreeText(
          fields.text,
          codeOf(fields),
          fields.width,
          false,
          measure,
          rich,
          fields.font ?? 0,
          fields.lineHeight ?? 0,
        );
        changes.push({
          op: 'update',
          id: target(key),
          fields: { width: box.width, height: box.height, handSized: false },
        });
      }

      continue;
    }

    const wide = property === 'width' || property === 'widthRatio';

    // A free text's height is its text's
    if (free && !wide) {
      continue;
    }

    const least = leastSideOf(fields.shape);
    const held = (side: number): number =>
      Math.min(MAX_BRICK_SIDE, Math.max(least, Math.round(side)));
    const side = held(value);
    const ratio =
      fields.shape === SHAPE_ICON ||
      (!free && (property === 'widthRatio' || property === 'heightRatio'));
    let width = wide ? side : fields.width;
    let height = wide ? fields.height : side;

    if (ratio) {
      if (wide) {
        height = held((side * fields.height) / Math.max(fields.width, 1));
      } else {
        width = held((side * fields.width) / Math.max(fields.height, 1));
      }
    }

    if (free && measure) {
      height = textHeight(
        fields.text,
        codeOf(fields),
        width,
        measure,
        SHAPE_TEXT,
        rich,
        0,
        fields.font ?? 0,
        fields.lineHeight ?? 0,
      );
    }

    if (width === fields.width && height === fields.height) {
      continue;
    }

    changes.push({
      op: 'update',
      id: target(key),
      fields: {
        width,
        height,
        handSized: true,
        ...typedSizes(
          fields,
          parentOf(key),
          width !== fields.width,
          !free && height !== fields.height,
        ),
      },
    });
  }

  return changes;
}

// The sizing of a brick of a layout whose width or height is typed: that side Fixed, the other as
// it was; nothing for one Fixed already, nor for a free text following its text, whose handSized
// says it
function typedSizes(
  fields: BrickFields,
  parent: LayoutParent | undefined,
  wide: boolean,
  tall: boolean,
): Partial<BrickFields> {
  const now = shownSizes(fields, parent);
  const follows =
    fields.shape === SHAPE_TEXT && (fields.sizing ?? 0) === 0 && now.width === SIZING_HUG;
  const frees =
    (wide && now.width !== SIZING_FIXED && !follows) || (tall && now.height !== SIZING_FIXED);

  return frees && inLayout(fields, parent)
    ? storedSizes({
        width: wide ? SIZING_FIXED : now.width,
        height: tall ? SIZING_FIXED : now.height,
      })
    : {};
}

/** The W and H fields' menus (docs/specs/frame-sizing.md, items 2 and 3): a layout frame's or its
 * child's side Fixed, hugging its contents or filling its frame, SIZING_FIXED to SIZING_FILL. */
export type SizeProperty = 'sizeWidth' | 'sizeHeight';

/**
 * absoluteEdits
 *
 * Args:    bricks: the bricks selected; value: whether their layout leaves them where they are;
 *          parentOf: the layout frame a brick is a child of
 * Returns: one `update` per brick it changes (docs/specs/layouts-without-limits.md, item 8): taken
 *          out of its layout, a side that filled it is Fixed as it is, since there is no slot left
 *          to fill; back in it, the layout places it where it now lies among the others
 */
export function absoluteEdits(
  bricks: readonly Picked[],
  value: boolean,
  parentOf: (key: string) => LayoutParent | undefined,
): BrickEdit[] {
  return bricks
    .filter(
      ({ fields }) =>
        fields.shape !== SHAPE_STROKE && !fields.locked && (fields.absolute === true) !== value,
    )
    .map(({ key, fields }) => {
      const sizes = shownSizes(fields, parentOf(key));
      const fills = sizes.width === SIZING_FILL || sizes.height === SIZING_FILL;
      const fixed = (size: number): number => (size === SIZING_FILL ? SIZING_FIXED : size);

      return {
        op: 'update' as const,
        id: target(key),
        fields: {
          absolute: value,
          ...(value && fills
            ? storedSizes({ width: fixed(sizes.width), height: fixed(sizes.height) })
            : {}),
        },
      };
    });
}

/**
 * clipEdits
 *
 * Args:    bricks: the bricks selected; value: whether the frames cut what they hold to their outline
 * Returns: one `update` per frame it changes (docs/specs/layouts-without-limits.md, item 12)
 */
export function clipEdits(bricks: readonly Picked[], value: boolean): BrickEdit[] {
  return bricks
    .filter(
      ({ fields }) =>
        fields.shape === SHAPE_FRAME && !fields.locked && (fields.clip === true) !== value,
    )
    .map(({ key }) => ({ op: 'update' as const, id: target(key), fields: { clip: value } }));
}

/**
 * isSizeProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is how a side is sized
 */
export function isSizeProperty(property: InspectorProperty): property is SizeProperty {
  return property === 'sizeWidth' || property === 'sizeHeight';
}

/**
 * sizingEdits
 *
 * Args:    bricks: the bricks selected; property: a side's sizing; value: SIZING_FIXED to
 *          SIZING_FILL; parentOf: the layout frame a brick is a child of
 * Returns: one `update` per brick whose sizing changes, its other side set to what it was by
 *          default; a child that fills along a frame that hugs sets that frame's side to Fixed
 *          (it has no space to share otherwise), as Figma does. None for a brick that may not be
 *          sized so (offersSize). The layouts place the rest in the same step
 */
export function sizingEdits(
  bricks: readonly Picked[],
  property: SizeProperty,
  value: number,
  parentOf: (key: string) => LayoutParent | undefined,
): BrickEdit[] {
  const axis = property === 'sizeWidth' ? 'width' : 'height';
  const changes = new Map<string, BrickEdit>();
  const set = (key: string, fields: BrickFields, sizes: Sizes): void => {
    const { sizing, handSized } = storedSizes(sizes);

    if (sizing !== (fields.sizing ?? 0) || handSized !== fields.handSized) {
      changes.set(key, { op: 'update', id: target(key), fields: { sizing, handSized } });
    }
  };

  for (const { key, fields } of bricks) {
    const parent = parentOf(key);

    if (
      fields.shape === SHAPE_STROKE ||
      fields.locked ||
      !inLayout(fields, parent) ||
      !offersSize(fields, parent, axis, value)
    ) {
      continue;
    }

    set(key, fields, { ...shownSizes(fields, parent), [axis]: value });

    if (
      value === SIZING_FILL &&
      parent &&
      parent.mode !== LAYOUT_GRID &&
      alongOf(parent.mode) === axis &&
      !parent.fields.locked &&
      !changes.has(parent.frame)
    ) {
      const own = shownSizes(parent.fields, parentOf(parent.frame));

      if (own[axis] === SIZING_HUG) {
        set(parent.frame, parent.fields, { ...own, [axis]: SIZING_FIXED });
      }
    }
  }

  return [...changes.values()];
}

/** A frame's layout settings the inspector sets (docs/specs/container-layout.md, item 9): the
 * mode, the gap and the padding in units (0 to 255, docs/specs/frame-sizing.md), the children's
 * alignment and the columns, 2 to 12. */
export type LayoutProperty =
  | 'layoutMode'
  | 'layoutGap'
  | 'layoutPadding'
  | 'layoutColumns'
  | 'layoutChildren'
  | 'layoutDirection';

const LAYOUT_FIELDS: Record<LayoutProperty, Exclude<keyof Layout, 'free'>> = {
  layoutMode: 'mode',
  layoutGap: 'gap',
  layoutPadding: 'padding',
  layoutColumns: 'columns',
  layoutChildren: 'children',
  layoutDirection: 'direction',
};

/**
 * isLayoutProperty
 *
 * Args:    property: one the inspector sets
 * Returns: whether it is a frame's layout setting
 */
export function isLayoutProperty(property: InspectorProperty): property is LayoutProperty {
  return property in LAYOUT_FIELDS;
}

// A layout with a gap or a padding in units: by their indexes when both are presets of its mode, so
// a frame of today's sizes keeps its bits, else as free values
function withSpacing(layout: Layout, property: 'gap' | 'padding', units: number): Layout {
  const value = Math.min(MAX_FREE_SPACING, Math.max(0, Math.round(units)));
  const gap = property === 'gap' ? value : layoutGap(layout);
  const padding = property === 'padding' ? value : layoutPadding(layout);
  const gaps: readonly number[] = isGraphMode(layout.mode) ? GRAPH_GAPS : LAYOUT_GAPS;
  const presets = {
    gap: gaps.indexOf(gap),
    padding: LAYOUT_PADDINGS.findIndex((p) => p === padding),
  };

  return presets.gap >= 0 && presets.padding >= 0
    ? { ...layout, ...presets, free: false }
    : { ...layout, gap, padding, free: true };
}

/**
 * layoutEdits
 *
 * Args:    bricks: the bricks selected; property: a layout setting; value: to what
 * Returns: one `update` per frame (not a portal) whose layout changes: a frame with none given the
 *          default layout with that setting, so choosing Column alone makes a usable table; [] for
 *          a value out of its range
 */
export function layoutEdits(
  bricks: readonly Picked[],
  property: LayoutProperty,
  value: number,
): BrickEdit[] {
  const changes: BrickEdit[] = [];

  for (const { key, fields } of bricks) {
    if (fields.shape !== SHAPE_FRAME || (fields.inside ?? 0) > 0) {
      continue;
    }

    const now = fields.layout ?? NO_LAYOUT;
    const from = now === NO_LAYOUT ? DEFAULT_LAYOUT : unpackLayout(now);
    const field = LAYOUT_FIELDS[property];
    const next =
      field === 'gap' || field === 'padding'
        ? withSpacing(from, field, value)
        : { ...from, [field]: value };
    const packed = packLayout(next);

    if (next.mode !== LAYOUT_NONE && !isLayout(packed)) {
      continue;
    }

    if (packed !== now) {
      changes.push({ op: 'update', id: target(key), fields: { layout: packed } });
    }
  }

  return changes;
}

// Whether an end is anchored, to a brick or to an arrow (docs/specs/free-anchors.md)
const anchoredEnd = (end: PageArrow['start']): boolean =>
  end.brick !== null || (end.arrow !== undefined && end.arrow !== null);

/**
 * followsChange
 *
 * Args:    fields: an arrow's; ends: its ends as drawn, x0, y0, x1, y1; follows: whether its free
 *          end is to follow its anchored end
 * Returns: the change making its free end carried at its offset as drawn, or free where it is
 *          drawn (docs/specs/free-anchors.md, item 3); undefined for an arrow with not exactly one
 *          end anchored, or already so
 */
export function followsChange(
  fields: PageArrow,
  ends: readonly [number, number, number, number],
  follows: boolean,
): Partial<PageArrow> | undefined {
  const startHeld = anchoredEnd(fields.start);
  const endHeld = anchoredEnd(fields.end);

  if (startHeld === endHeld) {
    return undefined;
  }

  const which = startHeld ? 'end' : 'start';
  const free = fields[which];
  const [x0, y0, x1, y1] = ends;
  const place = which === 'end' ? { x: x1, y: y1 } : { x: x0, y: y0 };
  const other = which === 'end' ? { x: x0, y: y0 } : { x: x1, y: y1 };

  if (follows === (free.carried === true)) {
    return undefined;
  }

  return {
    [which]: follows
      ? { brick: null, side: 0, at: 0, x: place.x - other.x, y: place.y - other.y, carried: true }
      : { brick: null, side: free.side, at: free.at, x: place.x, y: place.y },
  };
}

// A line's own width as a change: a preset's when it is one, else its half units, with the preset
// nearest for what reads no own width (docs/specs/arrow-free-values.md)
function lineWidthChange(units: number): Partial<PageArrow> {
  const halves = Math.min(MAX_BORDER_HALVES, Math.max(1, Math.round(units * 2)));
  const preset = [ARROW_THIN, ARROW_THICK].find((width) => strokeWidth(width) * 2 === halves);

  return preset === undefined
    ? { width: halves < 5 ? ARROW_THIN : ARROW_THICK, lineWidth: halves }
    : { width: preset, lineWidth: 0 };
}

// How many sizes a label has as presets: S to XL, the first of TEXT_SIZES
const LABEL_PRESETS = 4;

// A label's size as a change: a preset's when it is one, else its code, with the largest preset
// under it
function labelSizeChange(units: number): Partial<PageArrow> {
  const own = textOfSize(units);
  // A preset's size past XL, which a label keeps as its own: its code is its units
  const px = textUnits(textSizeCode(own.textSize, own.textPx));
  const presets: readonly number[] = TEXT_SIZES.slice(0, LABEL_PRESETS);
  const preset = presets.indexOf(px);

  return preset === -1
    ? {
        textSize: Math.max(0, presets.filter((size) => size < px).length - 1),
        textPx: own.textPx === 0 ? px : own.textPx,
      }
    : { textSize: preset, textPx: 0 };
}

/**
 * arrowInspectorEdits
 *
 * Args:    arrows: the arrows selected; property: an arrow's property; value: to what
 *          ('arrowWidth' in board units, 0.5 to 12; 'arrowDashed' LINE_SOLID, LINE_DASHED or
 *          LINE_DOTTED; 'arrowTextPx' in board units, 8 to 512)
 * Returns: one `update` per arrow whose value differs (docs/specs/arrows.md, Key functionality 10;
 *          docs/specs/arrow-free-values.md)
 */
export function arrowInspectorEdits(
  arrows: readonly PickedArrow[],
  property: InspectorProperty,
  value: number | boolean,
): ArrowEdit[] {
  const changes: ArrowEdit[] = [];

  for (const { key, fields, ends } of arrows) {
    let change: Partial<PageArrow> | undefined;

    if (property === 'arrowWidth' && arrowWidthOf(fields) !== value) {
      change = lineWidthChange(Number(value));
    } else if (property === 'arrowDashed' && arrowDashOf(fields) !== value) {
      // Both always sent: the page applies a change as it is, so a dash alone would keep its dots
      change = { dashed: Number(value) > 0, dotted: Number(value) === LINE_DOTTED };
    } else if ((property === 'startHead' || property === 'endHead') && fields[property] !== value) {
      change = { [property]: Number(value) };
    } else if (property === 'swapHeads' && fields.startHead !== fields.endHead) {
      change = { startHead: fields.endHead, endHead: fields.startHead };
    } else if (property === 'route' && fields.route !== value) {
      change = { route: Number(value), bends: [] };
    } else if (property === 'autoRoute' && fields.bends.length > 0) {
      change = { bends: [] };
    } else if (property === 'arrowTextPx' && arrowTextPxOf(fields) !== value) {
      change = labelSizeChange(Number(value));
    } else if ((property === 'color' || property === 'textColor') && fields.color !== value) {
      change = { color: Number(value) };
    } else if (property === 'follows' && ends) {
      change = followsChange(fields, ends, Boolean(value));
    }

    if (change) {
      changes.push({ op: 'update', kind: 'arrow', id: arrowTarget(key), fields: change });
    }
  }

  return changes;
}

/**
 * duplicateArrows
 *
 * Args:
 *   - arrows: the arrows selected
 *   - copied: the reference of each brick's copy, by the brick's key (the bricks copied with them)
 *   - ref:    gives each copy a reference of the page
 *
 * Returns: one `create` per arrow, DUPLICATE_OFFSET right and down: an end on a brick copied goes
 * to its copy, every other end is free (docs/specs/arrows.md, Key functionality 9)
 */
export function duplicateArrows(
  arrows: readonly PickedArrow[],
  copied: ReadonlyMap<string, string>,
  ref: () => string,
): (ArrowEdit & { op: 'create' })[] {
  const keys = [...copied.keys()];
  const index = new Map(keys.map((key, i) => [key, i]));

  return arrowCopies(
    copiedArrows(arrows, index),
    keys.map((key) => copied.get(key)),
    DUPLICATE_OFFSET,
    DUPLICATE_OFFSET,
    ref,
  );
}

/**
 * inspectorEdits
 *
 * Args:
 *   - bricks:   the bricks selected
 *   - property: what the press sets; value: to what
 *   - measure:  the font's widths, once loaded (a larger text size fits the box of a brick that
 *               follows its text only then, docs/specs/note.md)
 *
 * Returns: the changes, [] when every brick has the value already; a shape is not given to a note
 * (nor a note's to another brick), and a brick that follows its text grows when its new text size
 * or shape (a diamond's text box is smaller) needs it
 */
export function inspectorEdits(
  bricks: readonly Picked[],
  property: BrickProperty,
  value: number | boolean,
  measure: Measure | undefined,
): BrickEdit[] {
  if (property === 'angle' || property === 'turnBy') {
    return turnEdits(bricks, property, Number(value));
  }

  if (property === 'color' || property === 'strokeColor' || property === 'textColor') {
    return bricks.flatMap(({ key, fields }) => {
      const change = colourChange(fields, property, Number(value));

      return change ? [{ op: 'update' as const, id: target(key), fields: change }] : [];
    });
  }

  const changes: BrickEdit[] = [];

  for (const { key, fields } of bricks) {
    const free = fields.shape === SHAPE_TEXT;
    const frame = fields.shape === SHAPE_FRAME;
    const stroke = fields.shape === SHAPE_STROKE;

    // A stroke takes its width and kind; another brick none of a stroke's own
    if (stroke !== FOR_STROKES.includes(property)) {
      continue;
    }

    if (property === 'strokeWidth' || property === 'strokeKind') {
      const points = pointsOf(fields.points);
      const look =
        property === 'strokeWidth'
          ? withLook(points, Number(value))
          : withLook(points, undefined, Number(value));

      if (look[1] !== points[1] || look[2] !== points[2]) {
        changes.push({ op: 'update', id: target(key), fields: { points: toBase64(look) } });
      }

      continue;
    }

    if (
      (property === 'borderWidth'
        ? borderHalves(fields.border, fields.borderWidth) === Math.round(Number(value) * 2)
        : property === 'textPx'
          ? textUnits(codeOf(fields)) === Math.round(Number(value))
          : property === 'textSize'
            ? codeOf(fields) === value
            : fields[property] === value) ||
      (property === 'shape' && (fields.shape === SHAPE_NOTE || value === SHAPE_NOTE)) ||
      (property === 'shape' && (value === SHAPE_TEXT || value === SHAPE_FRAME || frame)) ||
      (property === 'align' && frame) ||
      (free && NOT_FOR_FREE_TEXT.includes(property)) ||
      // A picture takes its border, its colour and its angle alone (docs/specs/images.md)
      (fields.shape === SHAPE_IMAGE && property !== 'border' && property !== 'borderWidth') ||
      (property === 'shape' && value === SHAPE_IMAGE) ||
      // An icon takes its colour alone; no shape becomes one (docs/specs/icon-library.md)
      fields.shape === SHAPE_ICON ||
      (property === 'shape' && value === SHAPE_ICON)
    ) {
      continue;
    }

    // A width in units, stored in half units with the preset nearest; a text size in units, with
    // the preset of its band (docs/specs/free-values.md); a preset alone clears either
    const change: Partial<BrickFields> =
      property === 'borderWidth'
        ? borderOfWidth(Number(value) * 2)
        : property === 'textPx'
          ? textOfSize(Number(value))
          : { [property]: value };
    // The text's size code before and after (textSizeCode)
    const before = codeOf(fields);
    const after =
      property === 'textSize' || property === 'textPx'
        ? textSizeCode(change.textSize ?? 0, change.textPx ?? 0)
        : before;

    // A rectangle's outline goes when it becomes another shape, its opacity stays
    // (docs/specs/shape-settings.md)
    if (property === 'shape' && typeof value === 'number' && (fields.look ?? NO_LOOK) !== NO_LOOK) {
      const look = packFreeLook({
        radius: 8,
        slant: 0,
        points: 0,
        opacity: freeLookOf(fields.look ?? 0).opacity,
      });

      if (lookRule(value, look) === undefined && look !== fields.look) {
        change.look = look;
      }
    }

    // A free text hugs its text at its new size, smaller as well as larger
    if (free && after !== before && measure) {
      const box = fitFreeText(
        fields.text,
        after,
        fields.width,
        fields.handSized,
        measure,
        fields.rich === true,
        fields.font ?? 0,
        fields.lineHeight ?? 0,
      );
      change.width = box.width;
      change.height = box.height;
      changes.push({ op: 'update', id: target(key), fields: change });
      continue;
    }

    const grows = textUnits(after) > textUnits(before) || property === 'shape';

    // A frame's box is its own: its title lies above it (docs/specs/frames.md)
    if (grows && typeof value === 'number' && !fields.handSized && measure && !frame) {
      const box = fitBox(
        fields.text,
        after,
        fields.width,
        fields.height,
        measure,
        property === 'shape' ? value : fields.shape,
        fields.rich === true,
        fields.look ?? 0,
        fields.font ?? 0,
        fields.lineHeight ?? 0,
      );

      if (box.width > fields.width) {
        change.width = box.width;
      }

      if (box.height > fields.height) {
        change.height = box.height;
      }
    }

    changes.push({ op: 'update', id: target(key), fields: change });
  }

  return changes;
}

// A brick's colours changed (docs/specs/stroke-colour.md), undefined when they are so already:
// 'color' the whole brick, its border given back to it; 'strokeColor' a border alone, a picture's
// being its one colour; 'textColor' a text alone, a border that shows and follows it given the
// colour it had, so it does not move
function colourChange(
  fields: BrickFields,
  property: 'color' | 'strokeColor' | 'textColor',
  value: number,
): Partial<BrickFields> | undefined {
  const own = fields.strokeColor ?? null;
  const parts = hasStrokeColor(fields.shape);

  if (property === 'strokeColor' && parts) {
    return lineColorOf(fields) === value ? undefined : { strokeColor: value };
  }

  // A picture's one colour is its border's; every other brick's is its text's or its line's
  const picture = fields.shape === SHAPE_IMAGE;

  if ((property === 'textColor' && picture) || (property === 'strokeColor' && !picture)) {
    return undefined;
  }

  if (property === 'color' && own !== null) {
    return { color: value, strokeColor: null };
  }

  if (fields.color === value) {
    return undefined;
  }

  return property === 'textColor' && parts && own === null && fields.border !== BORDER_NONE
    ? { color: value, strokeColor: fields.color }
    : { color: value };
}

// The Angle row's changes (docs/specs/rotation.md, Key functionality 5): 'angle' gives each brick
// but a frame that angle; 'turnBy' turns the whole set by that much about the centre of the box
// that holds it, a frame's centre moving round without turning it
function turnEdits(
  bricks: readonly Picked[],
  property: 'angle' | 'turnBy',
  value: number,
): BrickEdit[] {
  const changes: BrickEdit[] = [];

  if (property === 'angle') {
    const angle = normalAngle(value);

    for (const { key, fields } of bricks) {
      if (fields.shape !== SHAPE_FRAME && fields.angle !== angle) {
        changes.push({ op: 'update', id: target(key), fields: { angle } });
      }
    }

    return changes;
  }

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const { fields } of bricks) {
    const box = turnedBox(fields);
    minX = Math.min(minX, box.minX);
    minY = Math.min(minY, box.minY);
    maxX = Math.max(maxX, box.maxX);
    maxY = Math.max(maxY, box.maxY);
  }

  const centre = { x: (minX + maxX) / 2, y: (minY + maxY) / 2 };

  for (const { key, fields } of bricks) {
    const next = turnedAbout(fields, centre, value);
    changes.push({
      op: 'update',
      id: target(key),
      fields: {
        x: next.x,
        y: next.y,
        angle: fields.shape === SHAPE_FRAME ? fields.angle : next.angle,
      },
    });
  }

  return changes;
}

/**
 * drawingOrder
 *
 * Args:    a, b: two bricks
 * Returns: their comparison in the drawing order: by order (docs/specs/stacking-order.md), then
 * the saved by id, then those of this page by their reference
 */
export function drawingOrder(a: Picked, b: Picked): number {
  if (a.fields.order !== b.fields.order) {
    return a.fields.order - b.fields.order;
  }

  const [idA, idB] = [target(a.key), target(b.key)];

  if (typeof idA === 'number' && typeof idB === 'number') {
    return idA - idB;
  }

  if (typeof idA === 'number') {
    return -1;
  }

  if (typeof idB === 'number') {
    return 1;
  }

  return idA < idB ? -1 : idA > idB ? 1 : 0;
}

/**
 * duplicates
 *
 * Args:    bricks: the bricks selected; ref: gives each copy a reference of the page
 * Returns: one `create` per brick, DUPLICATE_OFFSET right and down, in drawing order; none for a
 * copy that would leave the board's extent
 */
export function duplicates(
  bricks: readonly Picked[],
  ref: () => string,
): (BrickEdit & { op: 'create' })[] {
  return duplicatePairs(bricks, ref).map((pair) => pair.copy);
}

/**
 * duplicatePairs
 *
 * Args:    bricks: the bricks selected; ref: gives each copy a reference of the page; frameOf: the
 *          key of the frame a brick is in
 * Returns: duplicates()' copies, each with the key of the brick it copies
 */
export function duplicatePairs(
  bricks: readonly Picked[],
  ref: () => string,
  frameOf: (key: string) => string | undefined = () => undefined,
): { key: string; copy: BrickEdit & { op: 'create' } }[] {
  const pairs = [...bricks]
    .sort(drawingOrder)
    .filter(({ fields }) => {
      // A copy stays in its original's level: the board, or an inside (docs/specs/insides.md)
      const extent = extentAt(fields.x, fields.y);
      return (
        fields.x + DUPLICATE_OFFSET <= extent.maxX && fields.y + DUPLICATE_OFFSET <= extent.maxY
      );
    })
    .map(({ key, fields }) => ({
      key,
      copy: {
        op: 'create' as const,
        ref: ref(),
        // On top, in the originals' drawing order (docs/specs/stacking-order.md)
        brick: {
          ...fields,
          x: fields.x + DUPLICATE_OFFSET,
          y: fields.y + DUPLICATE_OFFSET,
          order: ORDER_TOP,
        },
      },
    }));
  const copied = new Map(pairs.map(({ key, copy }) => [key, copy.ref]));

  // In the copy of its frame when that is copied too, else in its original's
  // (docs/specs/layouts-without-limits.md, item 7)
  for (const { key, copy } of pairs) {
    const frame = frameOf(key);
    const made = frame === undefined ? undefined : copied.get(frame);

    if (made !== undefined) {
      copy.brick.parent = made;
    }
  }

  return pairs;
}
