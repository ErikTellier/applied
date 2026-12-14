// The selection's bar (docs/specs/whiteboard-shell.md, Key functionality 5): a small floating bar
// above the selection (under it when there is no room above, never over it, kept inside the
// board) with the daily settings of what is selected, "More" opening the context menu for the
// rest. Its values are the inspector's state (board/inspector-state.ts) and each control sends
// the inspector's own property and value to `engine.edit`, so the bar, the inspector and the
// keys stay one logic. A choice with many values (a palette, the sizes, the shapes) opens a small
// menu off the bar's side away from the selection. The bar follows the view by moving its own
// element when the engine's selection box changes: no React render while the view pans. A press
// on it keeps the keyboard where it was, so a text being written stays open.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { unpackLayout } from '@applied/contracts/layout';
import type { BoardEngine } from '../../board/board-engine.js';
import type { InspectorProperty } from '../../board/inspector-edits.js';
import type {
  ArrowInspectorState,
  Common,
  GroupingState,
  InspectorState,
  ShownInspector,
} from '../../board/inspector-state.js';
import { HeadPicker } from '../head-picker.js';
import { BoldIcon, ItalicIcon, LockIcon } from '../icons.js';
import {
  ALIGNS,
  BODY_SIZES,
  BORDER_WIDTHS,
  COLORS,
  FILLS,
  LAYOUT_MODES,
  ROUTES,
  SHAPES,
  STROKE_KINDS,
  STROKE_WIDTH_NAMES,
} from '../inspector.js';
import { placeBar, type BarPlace } from './bar-place.js';
import {
  AlignBottomsIcon,
  AlignCentresIcon,
  AlignLeftEdgesIcon,
  AlignMiddlesIcon,
  AlignRightEdgesIcon,
  AlignTopsIcon,
  BulletListIcon,
  CodeIcon,
  DashedLineIcon,
  DistributeAcrossIcon,
  DistributeDownIcon,
  GroupIcon,
  HighlighterIcon,
  MoreDotsIcon,
  PenIcon,
  ReplaceIcon,
  StrokeWidthIcon,
  UngroupIcon,
} from './selection-icons.js';
import './selection-bar.css';

/**
 * SelectionBarEngine
 *
 * Usage:  what the bar uses of the engine (the engine itself fits): the selection's box on the
 *         screen, the inspector's edits, align and distribute, group, lock, the icon library to
 *         replace an icon, and the context menu its "More" opens.
 */
export type SelectionBarEngine = Pick<
  BoardEngine,
  | 'selectionBox'
  | 'edit'
  | 'align'
  | 'distribute'
  | 'group'
  | 'ungroup'
  | 'toggleLock'
  | 'openLibrary'
  | 'openContextMenu'
>;

/**
 * SelectionBarProps
 *
 * Usage:  the bar's inputs.
 *   - engine:      the board's engine (SelectionBarEngine)
 *   - state:       what the inspector shows (`engine.inspector`, read with useSyncExternalStore);
 *                  undefined: no bar
 *   - textEditing: whether a text is being written (`engine.shell`'s `textEditing`): the text's
 *                  own bar then
 */
export interface SelectionBarProps {
  engine: SelectionBarEngine;
  state: ShownInspector | undefined;
  textEditing: boolean;
}

// What the bar is drawn for
type BarKind =
  | 'locked'
  | 'writing'
  | 'arrows'
  | 'several'
  | 'strokes'
  | 'images'
  | 'icons'
  | 'cards'
  | 'frames'
  | 'texts'
  | 'notes'
  | 'shapes';

/**
 * barKindOf
 *
 * Args:    state: what the inspector shows; textEditing: whether a text is being written
 * Returns: the bar it takes (spec §5's table), undefined for none (nothing selected, the
 *          Pencil's settings)
 */
export function barKindOf(
  state: ShownInspector | undefined,
  textEditing: boolean,
): BarKind | undefined {
  if (state === undefined || ('kind' in state && state.kind === 'pencil')) {
    return undefined;
  }

  if (state.locked === true) {
    return 'locked';
  }

  if ('kind' in state) {
    return 'arrows';
  }

  if (textEditing) {
    return 'writing';
  }

  if (state.count > 1 || state.grouping !== undefined) {
    return 'several';
  }

  return state.strokes
    ? 'strokes'
    : state.images
      ? 'images'
      : state.icons
        ? 'icons'
        : state.cards
          ? 'cards'
          : state.frames
            ? 'frames'
            : state.texts
              ? 'texts'
              : state.notes
                ? 'notes'
                : 'shapes';
}

// The menu of a choice open, by its name, and how to open or close one
interface Menus {
  open: string | undefined;
  toggle: (name: string) => void;
  close: () => void;
  below: boolean;
}

/**
 * SelectionBar
 *
 * Args:    see SelectionBarProps
 * Returns: the bar, placed over the board; nothing without a selection. Render it inside the
 *          element the board's canvas fills (positioned), so the engine's box and the bar share
 *          their origin.
 */
export function SelectionBar({
  engine,
  state,
  textEditing,
}: SelectionBarProps): ReactElement | null {
  const box = engine.selectionBox;
  const shown = useSyncExternalStore(box.subscribe, box.shown);
  const bar = useRef<HTMLDivElement>(null);
  const place = useRef<BarPlace>({ x: 0, y: 0, below: false, shown: false });
  const size = useRef({ width: 0, height: 0 });
  const [below, setBelow] = useState(false);
  // The menu open, by its name, for the state it was opened on: a new selection closes it
  const [opened, setOpened] = useState<{ name: string; on: ShownInspector } | undefined>(undefined);
  const open = opened !== undefined && opened.on === state ? opened.name : undefined;
  const kind = shown ? barKindOf(state, textEditing) : undefined;

  // The bar moved where the box asks, its menus' side noted (a render only when it changes)
  const position = useCallback((): void => {
    const element = bar.current;

    if (!element) {
      return;
    }

    const at = placeBar(box.get(), size.current.width, size.current.height, place.current);
    element.style.transform = `translate(${String(Math.round(at.x))}px, ${String(Math.round(at.y))}px)`;
    element.style.visibility = at.shown ? '' : 'hidden';
    setBelow(at.below);
  }, [box]);

  // Its size measured after each render (its buttons change with the selection), then placed
  useLayoutEffect(() => {
    const element = bar.current;

    if (element) {
      size.current.width = element.offsetWidth;
      size.current.height = element.offsetHeight;
      position();
    }
  });

  // It follows the box: the selection, its bricks or the view changed
  useEffect(() => box.subscribe(position), [box, position]);

  // A menu open closes at a press outside the bar
  useEffect(() => {
    if (open === undefined) {
      return;
    }

    const onPress = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || !bar.current?.contains(event.target)) {
        setOpened(undefined);
      }
    };
    window.addEventListener('pointerdown', onPress, true);

    return () => {
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [open]);

  if (kind === undefined || state === undefined) {
    return null;
  }

  const menus: Menus = {
    open,
    below,
    toggle: (name) => {
      setOpened(open === name ? undefined : { name, on: state });
    },
    close: () => {
      setOpened(undefined);
    },
  };
  const set = (property: InspectorProperty, value: number | boolean) => (): void => {
    engine.edit(property, value);
    setOpened(undefined);
  };
  const more = (
    <>
      <Separator />
      <BarButton
        label="More"
        onPress={(button) => {
          const rect = button.getBoundingClientRect();
          engine.openContextMenu(rect.left, rect.bottom + 6, 'selection');
        }}
      >
        <MoreDotsIcon />
      </BarButton>
    </>
  );

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="Selection"
      className={below ? 'selection-bar selection-bar-below' : 'selection-bar'}
      // A press keeps the keyboard where it is: an open text stays open, the board keeps its keys
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open !== undefined) {
          event.preventDefault();
          event.stopPropagation();
          setOpened(undefined);
        }
      }}
    >
      {kind === 'locked' && (
        <>
          <span className="selection-bar-note">
            <LockIcon />
            Locked
          </span>
          <BarButton label="Unlock" keys="Ctrl+Shift+L" text onPress={engine.toggleLock}>
            Unlock
          </BarButton>
          {more}
        </>
      )}
      {kind === 'writing' && 'fill' in state && (
        <WritingBar state={state} set={set} menus={menus} />
      )}
      {kind === 'arrows' && 'kind' in state && state.kind === 'arrows' && (
        <>
          <ArrowBar state={state} set={set} menus={menus} />
          {more}
        </>
      )}
      {kind === 'several' && 'fill' in state && (
        <>
          <SeveralBar state={state} engine={engine} set={set} menus={menus} />
          {more}
        </>
      )}
      {(kind === 'strokes' ||
        kind === 'images' ||
        kind === 'icons' ||
        kind === 'cards' ||
        kind === 'frames' ||
        kind === 'texts' ||
        kind === 'notes' ||
        kind === 'shapes') &&
        'fill' in state && (
          <>
            <BrickBar
              kind={kind}
              state={state}
              set={set}
              menus={menus}
              onReplaceIcon={() => {
                engine.openLibrary('replace');
              }}
            />
            {more}
          </>
        )}
    </div>
  );
}

// An edit's press: the property and its value sent, the menu closed
type Set = (property: InspectorProperty, value: number | boolean) => () => void;

// The bar of one kind of brick (spec §5): a shape, a note, a text, a frame, a picture, an icon,
// a page card, a stroke
function BrickBar({
  kind,
  state,
  set,
  menus,
  onReplaceIcon,
}: {
  kind: 'strokes' | 'images' | 'icons' | 'cards' | 'frames' | 'texts' | 'notes' | 'shapes';
  state: InspectorState;
  set: Set;
  menus: Menus;
  onReplaceIcon: () => void;
}): ReactElement {
  switch (kind) {
    case 'shapes':
      return (
        <>
          <FillChoice label="Fill" value={state.fill} set={set} menus={menus} />
          <ShapeChoice value={state.shape} set={set} menus={menus} />
          <SizeChoice value={state.textSize} set={set} menus={menus} />
          <AlignChoice value={state.align} set={set} menus={menus} />
        </>
      );
    case 'notes':
      return (
        <>
          <FillChoice label="Colour" value={state.fill} set={set} menus={menus} />
          <SizeChoice value={state.textSize} set={set} menus={menus} />
          <AlignChoice value={state.align} set={set} menus={menus} />
        </>
      );
    case 'texts':
      return (
        <>
          <SizeChoice value={state.textSize} set={set} menus={menus} />
          <LineStyleButtons state={state} set={set} styles={['bold', 'italic']} />
          <ColourChoice value={state.color} set={set} menus={menus} />
        </>
      );
    case 'cards':
      // A page card has its colour alone (docs/specs/page-cards-tile.md)
      return <FillChoice label="Colour" value={state.fill} set={set} menus={menus} />;
    case 'frames':
      return (
        <>
          <FillChoice label="Background" value={state.fill} set={set} menus={menus} />
          {state.portal === 0 && <LayoutChoice value={state.layout} set={set} menus={menus} />}
        </>
      );
    case 'images':
      return (
        <>
          <Choice
            name="border"
            label="Border"
            face={<span className="selection-bar-text">Border</span>}
            menus={menus}
          >
            {BORDER_WIDTHS.map((width) => (
              <BarButton
                key={width.label}
                label={`Border ${width.label.toLowerCase()}`}
                text
                pressed={state.border === width.value}
                onPress={set('border', width.value)}
              >
                {width.label}
              </BarButton>
            ))}
          </Choice>
          {state.bordered && <ColourChoice value={state.color} set={set} menus={menus} />}
        </>
      );
    case 'icons':
      return (
        <>
          {state.count === 1 && (
            <BarButton label="Replace the icon" keys="I" onPress={onReplaceIcon}>
              <ReplaceIcon />
            </BarButton>
          )}
          <ColourChoice value={state.color} set={set} menus={menus} />
        </>
      );
    case 'strokes':
      return <StrokeControls state={state} set={set} menus={menus} />;
  }
}

// A stroke's bar: pen or highlighter, its colour, its width
function StrokeControls({
  state,
  set,
  menus,
}: {
  state: InspectorState;
  set: Set;
  menus: Menus;
}): ReactElement {
  return (
    <>
      {STROKE_KINDS.map((stroke, index) => (
        <BarButton
          key={stroke.label}
          label={stroke.label}
          pressed={state.strokeKind === stroke.value}
          onPress={set('strokeKind', stroke.value)}
        >
          {index === 0 ? <PenIcon /> : <HighlighterIcon />}
        </BarButton>
      ))}
      <Separator />
      <ColourChoice value={state.color} set={set} menus={menus} />
      <Choice
        name="width"
        label={named('Width', state.strokeWidth)}
        face={<StrokeWidthIcon />}
        menus={menus}
      >
        {STROKE_WIDTH_NAMES.map((name, value) => (
          <BarButton
            key={name}
            label={name}
            text
            pressed={state.strokeWidth === value}
            onPress={set('strokeWidth', value)}
          >
            {name}
          </BarButton>
        ))}
      </Choice>
    </>
  );
}

// Several objects (spec §5): their count, align ×6, distribute ×2, group, the fill
function SeveralBar({
  state,
  engine,
  set,
  menus,
}: {
  state: InspectorState & GroupingState;
  engine: SelectionBarEngine;
  set: Set;
  menus: Menus;
}): ReactElement {
  const boxed = !state.texts && !state.strokes && !state.images && !state.icons;

  return (
    <>
      <span className="selection-bar-count" aria-label={`${String(state.count)} selected`}>
        {state.count}
      </span>
      <Separator />
      <BarButton
        label="Align left"
        onPress={() => {
          engine.align('left');
        }}
      >
        <AlignLeftEdgesIcon />
      </BarButton>
      <BarButton
        label="Align centres"
        onPress={() => {
          engine.align('centre');
        }}
      >
        <AlignCentresIcon />
      </BarButton>
      <BarButton
        label="Align right"
        onPress={() => {
          engine.align('right');
        }}
      >
        <AlignRightEdgesIcon />
      </BarButton>
      <BarButton
        label="Align tops"
        onPress={() => {
          engine.align('top');
        }}
      >
        <AlignTopsIcon />
      </BarButton>
      <BarButton
        label="Align middles"
        onPress={() => {
          engine.align('middle');
        }}
      >
        <AlignMiddlesIcon />
      </BarButton>
      <BarButton
        label="Align bottoms"
        onPress={() => {
          engine.align('bottom');
        }}
      >
        <AlignBottomsIcon />
      </BarButton>
      <Separator />
      <BarButton
        label="Distribute across"
        onPress={() => {
          engine.distribute('across');
        }}
      >
        <DistributeAcrossIcon />
      </BarButton>
      <BarButton
        label="Distribute down"
        onPress={() => {
          engine.distribute('down');
        }}
      >
        <DistributeDownIcon />
      </BarButton>
      {state.grouping !== undefined && <Separator />}
      {state.grouping === 'group' && (
        <BarButton label="Group" keys="Ctrl+G" onPress={engine.group}>
          <GroupIcon />
        </BarButton>
      )}
      {state.grouping === 'ungroup' && (
        <BarButton label="Ungroup" keys="Ctrl+Shift+G" onPress={engine.ungroup}>
          <UngroupIcon />
        </BarButton>
      )}
      {boxed && <FillChoice label="Fill" value={state.fill} set={set} menus={menus} />}
    </>
  );
}

// An arrow's or a line's bar (spec §5): its path, its heads, its colour, dashed
function ArrowBar({
  state,
  set,
  menus,
}: {
  state: ArrowInspectorState;
  set: Set;
  menus: Menus;
}): ReactElement {
  return (
    <>
      {ROUTES.map((route) => (
        <BarButton
          key={route.name}
          label={route.name}
          pressed={state.route === route.value}
          onPress={set('route', route.value)}
        >
          <route.icon />
        </BarButton>
      ))}
      <Separator />
      <div className="selection-bar-heads">
        <HeadPicker
          label="Start"
          value={state.start}
          onChoose={(head) => {
            set('startHead', head)();
          }}
        />
        <HeadPicker
          label="End"
          value={state.end}
          onChoose={(head) => {
            set('endHead', head)();
          }}
        />
      </div>
      <Separator />
      <ColourChoice value={state.color} set={set} menus={menus} />
      <BarButton
        label="Dashed"
        pressed={state.dashed === true}
        onPress={set('arrowDashed', state.dashed !== true)}
      >
        <DashedLineIcon />
      </BarButton>
    </>
  );
}

// The bar while a text is written (spec §5): what the text editor can do today
// (docs/specs/rich-text.md): bold, italic and code on its lines, bullets; the size, the alignment
// and a note's colour of the brick
function WritingBar({
  state,
  set,
  menus,
}: {
  state: InspectorState;
  set: Set;
  menus: Menus;
}): ReactElement {
  return (
    <>
      <LineStyleButtons state={state} set={set} styles={['bold', 'italic', 'mono']} />
      <Separator />
      <LineStyleButtons state={state} set={set} styles={['bullet']} />
      <Separator />
      <SizeChoice value={state.textSize} set={set} menus={menus} />
      {!state.frames && <AlignChoice value={state.align} set={set} menus={menus} />}
      {state.notes && state.count === 1 && (
        <FillChoice label="Note colour" value={state.fill} set={set} menus={menus} />
      )}
    </>
  );
}

// The line styles' buttons (docs/specs/rich-text.md, item 5): pressed when every line under the
// caret, or of the bricks, has the style
const LINE_STYLE_BUTTONS = {
  bold: { label: 'Bold', keys: 'Ctrl+B', property: 'lineBold', icon: BoldIcon },
  italic: { label: 'Italic', keys: 'Ctrl+I', property: 'lineItalic', icon: ItalicIcon },
  mono: { label: 'Code', keys: 'Ctrl+E', property: 'lineMono', icon: CodeIcon },
  bullet: { label: 'Bullets', keys: 'Ctrl+Shift+8', property: 'lineBullet', icon: BulletListIcon },
} as const;

function LineStyleButtons({
  state,
  set,
  styles,
}: {
  state: InspectorState;
  set: Set;
  styles: readonly (keyof typeof LINE_STYLE_BUTTONS)[];
}): ReactElement | null {
  if (!state.lineStyles) {
    return null;
  }

  return (
    <>
      {styles.map((style) => {
        const button = LINE_STYLE_BUTTONS[style];

        return (
          <BarButton
            key={style}
            label={button.label}
            keys={button.keys}
            pressed={state.lineStyles?.[style] ?? false}
            onPress={set(button.property, true)}
          >
            <button.icon />
          </BarButton>
        );
      })}
    </>
  );
}

// A choice's name, saying when the bricks differ
const named = (label: string, value: Common<unknown>): string =>
  value === 'mixed' ? `${label}: mixed` : label;

// The fills (a note's colour, a frame's background), as round swatches in a menu
function FillChoice({
  label,
  value,
  set,
  menus,
}: {
  label: string;
  value: Common<number>;
  set: Set;
  menus: Menus;
}): ReactElement {
  const shown = value === 'mixed' ? undefined : FILLS[value];

  return (
    <Choice
      name={`fill-${label}`}
      label={named(label, value)}
      face={<Swatch color={shown?.color} border={shown?.border} />}
      menus={menus}
    >
      {FILLS.map((fill, index) => (
        <BarButton
          key={fill.name}
          label={`${label} ${fill.name}`}
          pressed={value === index}
          onPress={set('fill', index)}
        >
          <Swatch color={fill.color} border={fill.border} />
        </BarButton>
      ))}
    </Choice>
  );
}

// The colours (a text's, an arrow's, a stroke's, an icon's), as round swatches in a menu
function ColourChoice({
  value,
  set,
  menus,
}: {
  value: Common<number>;
  set: Set;
  menus: Menus;
}): ReactElement {
  const shown = value === 'mixed' ? undefined : COLORS[value];

  return (
    <Choice
      name="colour"
      label={named('Colour', value)}
      face={<Swatch color={shown?.color} />}
      menus={menus}
    >
      {COLORS.map((colour, index) => (
        <BarButton
          key={colour.name}
          label={`Colour ${colour.name}`}
          pressed={value === index}
          onPress={set('color', index)}
        >
          <Swatch color={colour.color} />
        </BarButton>
      ))}
    </Choice>
  );
}

// A shape's outline: rectangle, ellipse, diamond
function ShapeChoice({
  value,
  set,
  menus,
}: {
  value: Common<number>;
  set: Set;
  menus: Menus;
}): ReactElement {
  const Shown = SHAPES.find((shape) => shape.value === value)?.icon ?? SHAPES[0].icon;

  return (
    <Choice name="shape" label={named('Shape', value)} face={<Shown />} menus={menus}>
      {SHAPES.map((shape) => (
        <BarButton
          key={shape.name}
          label={shape.name}
          pressed={value === shape.value}
          onPress={set('shape', shape.value)}
        >
          <shape.icon />
        </BarButton>
      ))}
    </Choice>
  );
}

// The text's size, S to XL
function SizeChoice({
  value,
  set,
  menus,
}: {
  value: Common<number>;
  set: Set;
  menus: Menus;
}): ReactElement {
  const shown = value === 'mixed' ? undefined : BODY_SIZES[value];

  return (
    <Choice
      name="size"
      label={named('Text size', value)}
      face={<span className="selection-bar-text">{shown ?? 'Aa'}</span>}
      menus={menus}
    >
      {BODY_SIZES.map((size, index) => (
        <BarButton
          key={size}
          label={`Text size ${size}`}
          text
          pressed={value === index}
          onPress={set('textSize', index)}
        >
          {size}
        </BarButton>
      ))}
    </Choice>
  );
}

// The text's alignment: left, centre, right
function AlignChoice({
  value,
  set,
  menus,
}: {
  value: Common<number>;
  set: Set;
  menus: Menus;
}): ReactElement {
  const Shown = ALIGNS.find((align) => align.value === value)?.icon ?? ALIGNS[1].icon;

  return (
    <Choice name="align" label={named('Align the text', value)} face={<Shown />} menus={menus}>
      {ALIGNS.map((align) => (
        <BarButton
          key={align.name}
          label={align.name}
          pressed={value === align.value}
          onPress={set('align', align.value)}
        >
          <align.icon />
        </BarButton>
      ))}
    </Choice>
  );
}

// A frame's layout: free, column, row, grid and the graph modes (docs/specs/container-layout.md)
function LayoutChoice({
  value,
  set,
  menus,
}: {
  value: Common<number>;
  set: Set;
  menus: Menus;
}): ReactElement {
  const mode = value === 'mixed' ? undefined : unpackLayout(value).mode;
  const current = LAYOUT_MODES.find((entry) => entry.value === mode);
  const Shown = current?.icon ?? LAYOUT_MODES[0]?.icon ?? GroupIcon;

  return (
    <Choice
      name="layout"
      label={value === 'mixed' ? 'Layout: mixed' : `Layout: ${current?.name ?? 'Free'}`}
      face={<Shown />}
      menus={menus}
    >
      {LAYOUT_MODES.map((entry) => (
        <BarButton
          key={entry.name}
          label={entry.name}
          pressed={mode === entry.value}
          onPress={set('layoutMode', entry.value)}
        >
          <entry.icon />
        </BarButton>
      ))}
    </Choice>
  );
}

// A choice's button, its face showing the value, and its menu of values while open: above the
// bar, or under it when the bar is under the selection, so it never covers the selection
function Choice({
  name,
  label,
  face,
  menus,
  children,
}: {
  name: string;
  label: string;
  face: ReactNode;
  menus: Menus;
  children: ReactNode;
}): ReactElement {
  const open = menus.open === name;

  return (
    <div className="selection-bar-choice">
      <button
        type="button"
        className="selection-bar-button"
        aria-label={label}
        title={label}
        aria-haspopup="true"
        aria-expanded={open}
        onClick={() => {
          menus.toggle(name);
        }}
      >
        {face}
      </button>
      {open && (
        <div
          role="group"
          aria-label={label}
          className={
            menus.below ? 'selection-bar-menu selection-bar-menu-below' : 'selection-bar-menu'
          }
        >
          {children}
        </div>
      )}
    </div>
  );
}

// A button of the bar: an icon (or a word), its name and key in its tooltip, pressed or not
function BarButton({
  label,
  keys,
  pressed,
  text = false,
  onPress,
  children,
}: {
  label: string;
  keys?: string;
  pressed?: boolean;
  text?: boolean;
  onPress: (button: HTMLButtonElement) => void;
  children: ReactNode;
}): ReactElement {
  return (
    <button
      type="button"
      className={text ? 'selection-bar-button selection-bar-word' : 'selection-bar-button'}
      aria-label={label}
      aria-keyshortcuts={keys}
      aria-pressed={pressed}
      title={keys === undefined ? label : `${label} (${keys})`}
      onClick={(event) => {
        onPress(event.currentTarget);
      }}
    >
      {children}
    </button>
  );
}

// A colour's round swatch; a mixed value drawn as a split one
function Swatch({
  color,
  border,
}: {
  color: string | undefined;
  border?: string | undefined;
}): ReactElement {
  return (
    <span
      className={
        color === undefined
          ? 'selection-bar-swatch selection-bar-swatch-mixed'
          : 'selection-bar-swatch'
      }
      style={color === undefined ? undefined : { background: color, borderColor: border ?? color }}
    />
  );
}

function Separator(): ReactElement {
  return <span className="selection-bar-separator" aria-hidden="true" />;
}
