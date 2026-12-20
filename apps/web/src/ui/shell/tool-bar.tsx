// The tool's bar (docs/specs/whiteboard-shell.md, §4, "the double toolbar"): a second, thinner row
// of blocks above the dock while the tool in use has settings, one block a setting, as on the
// design canvas. A choice is kept for the next brick drawn with the tool (tool-settings.ts); the
// bar only shows the settings and sends the choices. Each block is described as data (its name, its
// buttons: name, icon, pressed, value), so a tool's bar is a list, not markup of its own. A block of
// colours offers the page's own first, under its name (docs/specs/page-settings.md, item 4).
import { lazy, Suspense, type ReactElement, type ReactNode } from 'react';
import { ROUTE_CURVED, ROUTE_ELBOW, ROUTE_STRAIGHT } from '@applied/contracts/arrow';
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  ALIGN_RIGHT,
  BRICK_COLORS,
  BRICK_FILLS,
  COLOR_INK,
} from '@applied/contracts/brick';
import { STROKE_HIGHLIGHTER, STROKE_PEN } from '@applied/contracts/stroke';
import type { Tool } from '../../board/shell-store.js';
import {
  FRAME_PRESETS,
  settingToolOf,
  type FramePreset,
  type HeadsKind,
  type LineKind,
  type SettingTool,
  type ShapeKind,
  type ToolSettings,
} from '../../board/tool-settings.js';
import { COLOR_ROW, FILL_ROW, TEXT_ROW } from '../../board/palette-glsl.js';
import { usePageDesign } from '../page-design.js';
import { PATHS, PathIcon, SwatchDot, WidthLine } from './dock-icons.js';
import './dock.css';

// A tool's colours, with the picker's code: not in a whiteboard's first script
const PageColours = lazy(() =>
  import('../colour-picker.js').then((module) => ({ default: module.PageColours })),
);

/**
 * SetToolSetting
 *
 * Usage:  a tool's setting chosen: the engine's setToolSetting.
 */
export type SetToolSetting = <T extends SettingTool, K extends keyof ToolSettings[T]>(
  tool: T,
  key: K,
  value: ToolSettings[T][K],
) => void;

/**
 * ToolBarProps
 *
 * Usage:  what the tool's bar shows, and where its choices go.
 * Fields:
 *   - tool:      the tool in use (shell.tool): its settings are shown, none for a tool without
 *   - settings:  every tool's settings (engine.toolSettings.get(), read with
 *                useSyncExternalStore)
 *   - onSetting: a choice (engine.setToolSetting)
 *   - onDone:    the keyboard given back to the board after a choice
 */
export interface ToolBarProps {
  tool: Tool;
  settings: ToolSettings;
  onSetting: SetToolSetting;
  onDone?: (() => void) | undefined;
}

// One button of a block: its name (label and tooltip), what it shows, whether it is the choice
// made, and the choice
interface Choice {
  label: string;
  icon: ReactNode;
  pressed: boolean;
  choose: () => void;
  /** A text button (a size, B, I) rather than an icon's. */
  text?: boolean;
}

// What the page's own colours need in a block of colours: the palette's row and the field they are
// drawn from, the paint held ('mixed' when it is not this block's), a button's name, the choice
interface BlockPaint {
  row: number;
  field: 'fill' | 'color';
  value: number | 'mixed';
  nameOf: (name: string) => string;
  choose: (paint: number) => void;
}

// One block: a setting's name, its choices, and its paint when it is a colour
interface Block {
  label: string;
  choices: Choice[];
  paint?: BlockPaint;
}

// A colour as CSS, from its 0xRRGGBB
const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** The Shapes' fills, by their index in BRICK_FILLS, with their names. */
const SHAPE_FILLS = [
  { index: 0, name: 'White' },
  { index: 1, name: 'Grey' },
  { index: 2, name: 'Blue' },
  { index: 3, name: 'Green' },
  { index: 4, name: 'Yellow' },
  { index: 6, name: 'Pink' },
];

/** A note's colours, by their index in BRICK_FILLS. */
const NOTE_FILLS = [
  { index: 4, name: 'Yellow' },
  { index: 5, name: 'Orange' },
  { index: 6, name: 'Pink' },
  { index: 3, name: 'Green' },
  { index: 2, name: 'Blue' },
  { index: 7, name: 'Violet' },
];

/** A frame's backgrounds, by their index in BRICK_FILLS. */
const FRAME_FILLS = [
  { index: 0, name: 'White' },
  { index: 1, name: 'Grey' },
  { index: 2, name: 'Blue' },
];

/** The colours of an arrow and a text, by their index in BRICK_COLORS. */
const INKS = [
  { index: COLOR_INK, name: 'Ink' },
  { index: 1, name: 'Grey' },
  { index: 2, name: 'Blue' },
  { index: 3, name: 'Green' },
  { index: 6, name: 'Red' },
];

/** The Pencil's pens and highlighters, by their colour's index (the ribbon's names). */
const PENS = [
  { index: COLOR_INK, name: 'Black' },
  { index: 2, name: 'Blue' },
  { index: 6, name: 'Red' },
];
const HIGHLIGHTERS = [
  { index: 4, name: 'Yellow' },
  { index: 3, name: 'Green' },
];

/** The pen's widths' names, by their index in STROKE_WIDTHS, and their lines in the icon. */
const WIDTHS = [
  { name: 'Fine', line: 1.2 },
  { name: 'Medium', line: 2.2 },
  { name: 'Bold', line: 3.6 },
];

/** The shape kinds' names, keys included. */
const SHAPE_NAMES: Record<ShapeKind, string> = {
  rectangle: 'Rectangle (R)',
  ellipse: 'Ellipse (O)',
  diamond: 'Diamond (D)',
  rounded: 'Rounded rectangle',
  slanted: 'Slanted rectangle',
  pointed: 'Pointed rectangle',
};

const LINES: { kind: LineKind; name: string; d: string }[] = [
  { kind: 'solid', name: 'Solid line', d: PATHS.solid },
  { kind: 'dashed', name: 'Dashed line', d: PATHS.dashed },
  { kind: 'none', name: 'No line', d: PATHS.noLine },
];

const ROUTES = [
  { route: ROUTE_STRAIGHT, name: 'Straight', d: PATHS.straight },
  { route: ROUTE_ELBOW, name: 'Elbow', d: PATHS.elbow },
  { route: ROUTE_CURVED, name: 'Curve', d: PATHS.curve },
];

const HEADS: { heads: HeadsKind; name: string; d: string }[] = [
  { heads: 'none', name: 'No head', d: PATHS.noHead },
  { heads: 'end', name: 'Arrow at the end', d: PATHS.endHead },
  { heads: 'both', name: 'Arrows at both ends', d: PATHS.bothHeads },
  { heads: 'crow', name: "Crow's foot", d: PATHS.crowFoot },
];

const ALIGNS = [
  { align: ALIGN_LEFT, name: 'Align left', d: PATHS.alignLeft },
  { align: ALIGN_CENTER, name: 'Align centre', d: PATHS.alignCentre },
  { align: ALIGN_RIGHT, name: 'Align right', d: PATHS.alignRight },
];

const TEXT_SIZES = ['S', 'M', 'L', 'XL'];

const FRAME_ICONS: Record<FramePreset, string> = {
  free: PATHS.free,
  slide: PATHS.slide,
  a4: PATHS.a4,
  phone: PATHS.phone,
  desktop: PATHS.desktop,
};

/**
 * toolBarBlocks
 *
 * Args:    tool: the tool in use; settings: every tool's; set: a choice
 * Returns: the blocks of the tool's bar, in order; none for a tool without settings
 * Purpose: the bar's content as data, which the bar draws and the tests read
 */
export function toolBarBlocks(tool: Tool, settings: ToolSettings, set: SetToolSetting): Block[] {
  const icon = (d: string): ReactNode => <PathIcon d={d} size={16} width={1.7} />;
  const swatch = (color: number, wide = false): ReactNode => (
    <SwatchDot color={css(color)} wide={wide} />
  );

  switch (settingToolOf(tool)) {
    case 'shapes': {
      const { shape, fill, line } = settings.shapes;

      return [
        {
          label: 'Shape',
          choices: (Object.keys(SHAPE_NAMES) as ShapeKind[]).map((kind) => ({
            label: SHAPE_NAMES[kind],
            icon: icon(PATHS[kind]),
            pressed: shape === kind,
            choose: () => {
              set('shapes', 'shape', kind);
            },
          })),
        },
        {
          label: 'Fill',
          paint: {
            row: FILL_ROW,
            field: 'fill',
            value: fill,
            nameOf: (name) => `${name} fill`,
            choose: (paint) => {
              set('shapes', 'fill', paint);
            },
          },
          choices: SHAPE_FILLS.map(({ index, name }) => ({
            label: `${name} fill`,
            icon: swatch(BRICK_FILLS[index] ?? 0xffffff),
            pressed: fill === index,
            choose: () => {
              set('shapes', 'fill', index);
            },
          })),
        },
        {
          label: 'Line',
          choices: LINES.map(({ kind, name, d }) => ({
            label: name,
            icon: icon(d),
            pressed: line === kind,
            choose: () => {
              set('shapes', 'line', kind);
            },
          })),
        },
      ];
    }
    case 'arrow': {
      const { route, heads, color, dashed } = settings.arrow;
      const blocks: Block[] = [
        {
          label: 'Path',
          choices: ROUTES.map((one) => ({
            label: one.name,
            icon: icon(one.d),
            pressed: route === one.route,
            choose: () => {
              set('arrow', 'route', one.route);
            },
          })),
        },
        {
          label: 'Heads',
          choices: HEADS.map((one) => ({
            label: one.name,
            icon: icon(one.d),
            pressed: heads === one.heads,
            choose: () => {
              set('arrow', 'heads', one.heads);
            },
          })),
        },
        inkBlock(COLOR_ROW, color, (index) => {
          set('arrow', 'color', index);
        }),
        {
          label: 'Line',
          choices: LINES.slice(0, 2).map(({ kind, name, d }) => ({
            label: name,
            icon: icon(d),
            pressed: dashed === (kind === 'dashed'),
            choose: () => {
              set('arrow', 'dashed', kind === 'dashed');
            },
          })),
        },
      ];

      // The Line (L) draws without heads whatever they are
      return tool === 'line' ? blocks.filter((block) => block.label !== 'Heads') : blocks;
    }
    case 'text': {
      const { size, bold, italic, align, color } = settings.text;

      return [
        {
          label: 'Size',
          choices: TEXT_SIZES.map((name, index) => ({
            label: `Size ${name}`,
            icon: name,
            text: true,
            pressed: size === index,
            choose: () => {
              set('text', 'size', index);
            },
          })),
        },
        {
          label: 'Style',
          choices: [
            {
              label: 'Bold (Ctrl+B)',
              icon: <b>B</b>,
              text: true,
              pressed: bold,
              choose: () => {
                set('text', 'bold', !bold);
              },
            },
            {
              label: 'Italic (Ctrl+I)',
              icon: <i>I</i>,
              text: true,
              pressed: italic,
              choose: () => {
                set('text', 'italic', !italic);
              },
            },
          ],
        },
        {
          label: 'Align',
          choices: ALIGNS.map((one) => ({
            label: one.name,
            icon: icon(one.d),
            pressed: align === one.align,
            choose: () => {
              set('text', 'align', one.align);
            },
          })),
        },
        inkBlock(TEXT_ROW, color, (index) => {
          set('text', 'color', index);
        }),
      ];
    }
    case 'note': {
      const { color, size } = settings.note;

      return [
        {
          label: 'Colour',
          paint: {
            row: FILL_ROW,
            field: 'fill',
            value: color,
            nameOf: (name) => `${name} note`,
            choose: (paint) => {
              set('note', 'color', paint);
            },
          },
          choices: NOTE_FILLS.map(({ index, name }) => ({
            label: `${name} note`,
            icon: swatch(BRICK_FILLS[index] ?? 0xffffff),
            pressed: color === index,
            choose: () => {
              set('note', 'color', index);
            },
          })),
        },
        {
          label: 'Size',
          choices: TEXT_SIZES.slice(0, 3).map((name, index) => ({
            label: `Note size ${name}`,
            icon: name,
            text: true,
            pressed: size === index,
            choose: () => {
              set('note', 'size', index);
            },
          })),
        },
      ];
    }
    case 'frame': {
      const { preset, background } = settings.frame;

      return [
        {
          label: 'Format',
          choices: FRAME_PRESETS.map((format) => ({
            label: format.preset === 'free' ? 'Free size' : format.name,
            icon: icon(FRAME_ICONS[format.preset]),
            pressed: preset === format.preset,
            choose: () => {
              set('frame', 'preset', format.preset);
            },
          })),
        },
        {
          label: 'Background',
          paint: {
            row: FILL_ROW,
            field: 'fill',
            value: background,
            nameOf: (name) => `${name} background`,
            choose: (paint) => {
              set('frame', 'background', paint);
            },
          },
          choices: FRAME_FILLS.map(({ index, name }) => ({
            label: `${name} background`,
            icon: swatch(BRICK_FILLS[index] ?? 0xffffff),
            pressed: background === index,
            choose: () => {
              set('frame', 'background', index);
            },
          })),
        },
      ];
    }
    case 'draw': {
      const { color, width, kind } = settings.draw;
      const ink = (index: number, highlighter: boolean) => () => {
        set('draw', 'kind', highlighter ? STROKE_HIGHLIGHTER : STROKE_PEN);
        set('draw', 'color', index);
      };
      const paintOf = (highlighter: boolean): BlockPaint => ({
        row: COLOR_ROW,
        field: 'color',
        value: (kind === STROKE_HIGHLIGHTER) === highlighter ? color : 'mixed',
        nameOf: (name) => `${name} ${highlighter ? 'highlighter' : 'pen'}`,
        choose: (paint) => {
          ink(paint, highlighter)();
        },
      });

      return [
        {
          label: 'Pens',
          paint: paintOf(false),
          choices: PENS.map(({ index, name }) => ({
            label: `${name} pen`,
            icon: swatch(BRICK_COLORS[index] ?? 0),
            pressed: kind === STROKE_PEN && color === index,
            choose: ink(index, false),
          })),
        },
        {
          label: 'Highlighters',
          paint: paintOf(true),
          choices: HIGHLIGHTERS.map(({ index, name }) => ({
            label: `${name} highlighter`,
            icon: swatch(BRICK_COLORS[index] ?? 0, true),
            pressed: kind === STROKE_HIGHLIGHTER && color === index,
            choose: ink(index, true),
          })),
        },
        {
          label: 'Width',
          choices: WIDTHS.map(({ name, line }, index) => ({
            label: name,
            icon: <WidthLine width={line} />,
            pressed: width === index,
            choose: () => {
              set('draw', 'width', index);
            },
          })),
        },
      ];
    }
    case undefined:
      return [];
  }
}

// The colours of an arrow or a text (`row`, the palette's): their swatches, the one chosen pressed
function inkBlock(row: number, color: number, choose: (index: number) => void): Block {
  return {
    label: 'Colour',
    paint: { row, field: 'color', value: color, nameOf: (name) => `${name} colour`, choose },
    choices: INKS.map(({ index, name }) => ({
      label: `${name} colour`,
      icon: <SwatchDot color={css(BRICK_COLORS[index] ?? 0)} />,
      pressed: color === index,
      choose: () => {
        choose(index);
      },
    })),
  };
}

/**
 * ToolBar
 *
 * Args:    props: ToolBarProps
 * Returns: the tool's blocks above the dock, nothing for a tool without settings
 */
export function ToolBar({ tool, settings, onSetting, onDone }: ToolBarProps): ReactElement | null {
  const blocks = toolBarBlocks(tool, settings, onSetting);
  // A page without colours has the bar it always had
  const ownColours = usePageDesign().colours.length > 0;

  if (blocks.length === 0) {
    return null;
  }

  return (
    <div className="shell-tool-bar">
      {blocks.map((block) => {
        const choices = block.choices.map((choice) => (
          <button
            key={choice.label}
            type="button"
            className={choice.text ? 'shell-tool-button text' : 'shell-tool-button'}
            aria-label={choice.label}
            title={choice.label}
            aria-pressed={choice.pressed}
            onClick={() => {
              choice.choose();
              onDone?.();
            }}
          >
            {choice.icon}
          </button>
        ));
        const paint = ownColours ? block.paint : undefined;

        return (
          <div
            // The tool named too: why a colour was not kept is not shown under another tool's
            key={`${settingToolOf(tool) ?? ''} ${block.label}`}
            role="toolbar"
            aria-label={block.label}
            className={paint ? 'shell-tool-block colours' : 'shell-tool-block'}
          >
            {paint ? (
              <>
                <Suspense fallback={null}>
                  <PageColours
                    row={paint.row}
                    field={paint.field}
                    value={paint.value}
                    nameOf={paint.nameOf}
                    onPick={(picked) => {
                      paint.choose(picked);
                      onDone?.();
                    }}
                  />
                </Suspense>
                <div className="shell-tool-theme">{choices}</div>
              </>
            ) : (
              choices
            )}
          </div>
        );
      })}
    </div>
  );
}
