// The tools' settings (docs/specs/whiteboard-shell.md, §4): each drawing tool keeps the choices made
// in the tool's bar, and the next brick or arrow drawn with it takes them, as the Pencil's next line
// takes its pen (pencil.ts). The settings are plain values in a small store the bar reads with
// useSyncExternalStore; the engine turns them into the look of what a tool creates (a
// NewBrickStyle for creation.ts, heads, dash and colour for arrow-creation.ts). Pure, so the
// defaults and the choices are tested without a board.
import { HEAD_ARROW, HEAD_MANY, HEAD_NONE, ROUTE_ELBOW } from '@applied/contracts/arrow';
import { ALIGN_LEFT, BORDER_NONE, BORDER_THIN, COLOR_INK } from '@applied/contracts/brick';
import { CORNERS_PILL, DEFAULT_LOOK, packLook } from '@applied/contracts/look';
import { STROKE_MEDIUM, STROKE_PEN } from '@applied/contracts/stroke';
import type { NewBrickStyle } from './creation.js';
import type { PencilSettings } from './pencil.js';
import type { Tool } from './shell-store.js';

/**
 * ShapeKind
 *
 * Usage:  what the Shapes tool draws: a rectangle, an ellipse, a diamond, or one of the
 *         rectangle's outlines (docs/specs/shape-settings.md): rounded (a pill), slanted
 *         (input / output), pointed (preparation).
 */
export type ShapeKind = 'rectangle' | 'ellipse' | 'diamond' | 'rounded' | 'slanted' | 'pointed';

/** The shape kinds, in the bar's order. */
export const SHAPE_KINDS: readonly ShapeKind[] = [
  'rectangle',
  'ellipse',
  'diamond',
  'rounded',
  'slanted',
  'pointed',
];

/** A shape's or a frame's line: solid, dashed, or none. */
export type LineKind = 'solid' | 'dashed' | 'none';

/** An arrow's heads: none (a line), at its end, at both ends, a crow's foot at its end. */
export type HeadsKind = 'none' | 'end' | 'both' | 'crow';

/** A frame's format (its first size): free, a 16:9 slide, A4, a phone, a desktop. */
export type FramePreset = 'free' | 'slide' | 'a4' | 'phone' | 'desktop';

/** The frame formats, in the bar's order: their name and their first size, in board units. */
export const FRAME_PRESETS: readonly {
  preset: FramePreset;
  name: string;
  width: number;
  height: number;
}[] = [
  { preset: 'free', name: 'Free', width: 800, height: 600 },
  { preset: 'slide', name: 'Slide 16:9', width: 1280, height: 720 },
  { preset: 'a4', name: 'A4', width: 794, height: 1123 },
  { preset: 'phone', name: 'Phone', width: 390, height: 844 },
  { preset: 'desktop', name: 'Desktop', width: 1440, height: 900 },
];

/** A note's sizes S, M, L: its side when drawn by a click, in board units (M is today's). */
export const NOTE_SIDES = [160, 200, 280] as const;

/**
 * ToolSettings
 *
 * Usage:  every tool's settings. shapes: the kind, the fill (a paint), the line;
 *         arrow: the route (ROUTE_*), the heads, the colour (a paint), dashed;
 *         text: the size (index in TEXT_SIZES), bold, italic, the alignment (ALIGN_*), the colour;
 *         note: the colour (a paint), the size (index in NOTE_SIDES); frame: the
 *         format, the background (a paint); draw: the Pencil's (pencil.ts). A paint is a theme's
 *         index or the id of a colour of the board.
 */
export interface ToolSettings {
  shapes: { shape: ShapeKind; fill: number; line: LineKind };
  arrow: { route: number; heads: HeadsKind; color: number; dashed: boolean };
  text: { size: number; bold: boolean; italic: boolean; align: number; color: number };
  note: { color: number; size: number };
  frame: { preset: FramePreset; background: number };
  draw: PencilSettings;
}

/** A tool that has settings, by its settings' name. */
export type SettingTool = keyof ToolSettings;

/** The settings before any choice: the look each tool drew before the tool's bar. */
export const DEFAULT_TOOL_SETTINGS: ToolSettings = {
  shapes: { shape: 'rectangle', fill: 0, line: 'solid' },
  arrow: { route: ROUTE_ELBOW, heads: 'end', color: COLOR_INK, dashed: false },
  text: { size: 1, bold: false, italic: false, align: ALIGN_LEFT, color: COLOR_INK },
  note: { color: 4, size: 1 },
  frame: { preset: 'free', background: 0 },
  draw: { color: COLOR_INK, width: STROKE_MEDIUM, kind: STROKE_PEN },
};

/**
 * withSetting
 *
 * Args:    settings: the settings now; tool: whose; key: which; value: its new value
 * Returns: the settings with that one changed (the same object when it already was so)
 */
export function withSetting<T extends SettingTool, K extends keyof ToolSettings[T]>(
  settings: ToolSettings,
  tool: T,
  key: K,
  value: ToolSettings[T][K],
): ToolSettings {
  if (settings[tool][key] === value) {
    return settings;
  }

  return { ...settings, [tool]: { ...settings[tool], [key]: value } };
}

/**
 * ToolSettingsStore
 *
 * Usage:  `get()` the settings (the same object while nothing changed), `subscribe(listener)` to
 *         be told of a change (both fit useSyncExternalStore), `set(tool, key, value)` a choice.
 */
export class ToolSettingsStore {
  private settings: ToolSettings;
  private readonly listeners = new Set<() => void>();

  constructor(initial: ToolSettings = DEFAULT_TOOL_SETTINGS) {
    this.settings = initial;
  }

  readonly get = (): ToolSettings => this.settings;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * set
   *
   * Args:    tool: whose setting; key: which; value: its new value
   * Purpose: the choice kept for the tool's next brick, the listeners told if it changed
   */
  set<T extends SettingTool, K extends keyof ToolSettings[T]>(
    tool: T,
    key: K,
    value: ToolSettings[T][K],
  ): void {
    const next = withSetting(this.settings, tool, key, value);

    if (next === this.settings) {
      return;
    }

    this.settings = next;

    for (const listener of this.listeners) {
      listener();
    }
  }
}

/**
 * shapeToolOf
 *
 * Args:    kind: a shape kind
 * Returns: the tool that draws it: an outline is the Rectangle's
 */
export function shapeToolOf(kind: ShapeKind): 'rectangle' | 'ellipse' | 'diamond' {
  return kind === 'ellipse' || kind === 'diamond' ? kind : 'rectangle';
}

/**
 * settingToolOf
 *
 * Args:    tool: the tool in use
 * Returns: the settings it draws with (the Shapes' for the rectangle, the ellipse and the
 *          diamond, the Arrow's for the line), undefined for a tool without
 */
export function settingToolOf(tool: Tool): SettingTool | undefined {
  return SETTING_TOOLS[tool];
}

// The settings each drawing tool takes
const SETTING_TOOLS: Partial<Record<Tool, SettingTool>> = {
  rectangle: 'shapes',
  ellipse: 'shapes',
  diamond: 'shapes',
  arrow: 'arrow',
  line: 'arrow',
  text: 'text',
  note: 'note',
  frame: 'frame',
  pencil: 'draw',
};

// The looks of the rectangle's outlines, packed (inspector-edits.ts's presets Terminal,
// Input / output and Preparation)
const OUTLINE_LOOKS: Partial<Record<ShapeKind, number>> = {
  rounded: packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL }),
  slanted: packLook({ ...DEFAULT_LOOK, slant: 1 }),
  pointed: packLook({ ...DEFAULT_LOOK, points: 2 }),
};

/**
 * brickStyleOf
 *
 * Args:    tool: the tool drawing a brick; settings: the tools' settings
 * Returns: the look its next brick takes over the tool's own (creation.ts): the Shapes' fill,
 *          line and outline, the Text's size, alignment and colour, the Note's colour and size,
 *          the Frame's background and format (its first size, its aspect kept by a drag)
 */
export function brickStyleOf(tool: Tool, settings: ToolSettings): NewBrickStyle {
  const kind = settingToolOf(tool);

  if (kind === 'shapes') {
    const { shape, fill, line } = settings.shapes;
    const look = tool === 'rectangle' ? OUTLINE_LOOKS[shape] : undefined;

    return {
      fill,
      border: line === 'none' ? BORDER_NONE : BORDER_THIN,
      dashed: line === 'dashed',
      ...(look === undefined ? {} : { look }),
    };
  }

  if (kind === 'text') {
    const { size, align, color } = settings.text;
    return { textSize: size, align, color };
  }

  if (kind === 'note') {
    const side = NOTE_SIDES[settings.note.size] ?? NOTE_SIDES[1];
    return { fill: settings.note.color, click: { width: side, height: side } };
  }

  if (kind === 'frame') {
    const format = FRAME_PRESETS.find(({ preset }) => preset === settings.frame.preset);
    const click = format ? { width: format.width, height: format.height } : undefined;

    return {
      fill: settings.frame.background,
      ...(click ? { click } : {}),
      ...(click && settings.frame.preset !== 'free' ? { aspect: click.width / click.height } : {}),
    };
  }

  return {};
}

/**
 * ArrowStyle
 *
 * Usage:  what an arrow drawn next takes: its heads (HEAD_*), route, colour and dash.
 */
export interface ArrowStyle {
  startHead: number;
  endHead: number;
  route: number;
  color: number;
  dashed: boolean;
}

/**
 * arrowStyleOf
 *
 * Args:    tool: 'arrow' or 'line'; settings: the tools' settings
 * Returns: the Arrow's settings as an arrow's fields; the Line (L) draws them with no head
 */
export function arrowStyleOf(tool: Tool, settings: ToolSettings): ArrowStyle {
  const { route, heads, color, dashed } = settings.arrow;
  const none = tool === 'line' || heads === 'none';

  return {
    startHead: !none && heads === 'both' ? HEAD_ARROW : HEAD_NONE,
    endHead: none ? HEAD_NONE : heads === 'crow' ? HEAD_MANY : HEAD_ARROW,
    route,
    color,
    dashed,
  };
}
