// The bar of what is chosen on a board (docs/specs/one-simple-app.md, item 5): by its kind, the settings
// everyone changes, drawn by the panel's own sections in a card, so that a colour is tried and set as there. A
// database page's objects have theirs (database-bar.tsx), fetched with the first of them. Nothing while
// something is moved, written or played: the bar is for what is chosen and at rest.
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from 'react';
import { isArrowKey } from '../../board/arrows.js';
import type { BoardEngine } from '../../board/board-engine.js';
import type { Common, ShownInspector } from '../../board/inspector-state.js';
import { boardPaints, COLOR_ROW, FILL_ROW } from '../../board/palette-glsl.js';
import type { DatabaseDesk } from '../../database/editing/desk.js';
import { LockIcon } from '../action-icons.js';
import { cssOf } from '../colour-picker.js';
import { ArrowPath, ArrowStroke } from '../inspector/arrow.js';
import { ShapeSection } from '../inspector/box.js';
import { ICONS } from '../inspector/controls.js';
import { AutoLayoutSection } from '../inspector/frame.js';
import { CropContext, EditEachContext, RestyleContext } from '../inspector/restyle.js';
import {
  AlignSection,
  colourOf,
  FillSection,
  StrokeSection,
  TextSection,
  type InspectorActions,
} from '../inspector/sections.js';
import { Section } from '../inspector/controls.js';
import { StrokePanel } from '../inspector/stroke.js';
import { Swatches } from '../inspector/swatches.js';
import { TableCells, TableLines, TableText } from '../inspector/table.js';
import { TryColourContext } from '../inspector/try-colour.js';
import { loadedOnce } from '../loaded.js';
import { PATHS, PathIcon } from '../shell/dock-icons.js';
import { LinkIcon, TidyIcon } from '../shell/selection-icons.js';
import { Bar, Dot, type BarItem } from './bar.js';
import { apartFrom, besidePins, boxAround, clearOf, placeBar, type Box } from './place.js';

const databaseBar = loadedOnce(() =>
  import('./database-bar.js').then((module) => module.DatabaseBar),
);
const ignore = (): void => undefined;
// The cells chosen of a small table, and its grips (grid-desk.ts)
const CELLS = '.grid-desk.active .grid-ring, .grid-desk.active .grid-head';
// A frame or two after what moved last, the screens' bars are at their place too
const SETTLING_FRAMES = 3;

// The remarks' pins in sight: how many is read at each frame, which costs nothing of a live list
const PINS = document.getElementsByClassName('remark-pin');

// The boxes of the screens' bars, of the remarks' pins or of a table's cells, in the board
function boxesIn(bar: HTMLElement, elements: Iterable<Element>): Box[] {
  const board = bar.offsetParent?.getBoundingClientRect();
  return [...elements].map((one) => {
    const { x, y, width, height } = one.getBoundingClientRect();
    return { x: x - (board?.x ?? 0), y: y - (board?.y ?? 0), width, height };
  });
}

/** What the bar uses of the engine (the engine itself fits). */
type BarEngine = Pick<
  BoardEngine,
  | 'inspector'
  | 'selection'
  | 'editor'
  | 'view'
  | 'viewport'
  | 'play'
  | 'blocks'
  | 'tryColour'
  | 'cells'
>;

/**
 * ObjectBar
 *
 * Args:    engine; desk: a database page's; actions: the panel's; onSettings: opens the panel
 * Returns: the bar of what is chosen, nothing when nothing is or while it is not at rest
 */
export function ObjectBar({
  engine,
  desk,
  actions,
  onSettings,
}: {
  engine: BarEngine;
  desk: DatabaseDesk | undefined;
  actions: InspectorActions;
  onSettings: () => void;
}): ReactElement | null {
  const state = useSyncExternalStore(engine.inspector.subscribe, engine.inspector.get);
  const { playing } = useSyncExternalStore(engine.play.subscribe, engine.play.get);
  const draft = useSyncExternalStore(engine.blocks.subscribe, engine.blocks.get);

  // What was just made goes from the page's reference to the server's number once it is baked: it is still what is
  // chosen, whose bar keeps its bubble open
  const chosen = [...engine.selection.selected].join(' ');
  const [barOf, setBarOf] = useState(chosen);
  const same = barOf === chosen || sameObjects(engine, barOf, chosen);

  if (!same) {
    setBarOf(chosen);
  }

  // Where what is chosen is, worked out again only when it changed: the view alone moves the bar then
  const box = useMemo<Box | undefined>(
    () => (state ? boxAround(boxesOf(engine)) : undefined),
    [engine, state],
  );
  // Over a database's object, whose rows go down, and over a value whose slider is under it
  const over = desk !== undefined || document.querySelector('[data-place="slider"]') !== null;
  const placed = useRef({ wanted: '', frames: 0 });
  const place = useCallback(
    (bar: HTMLElement): void => {
      const size = { width: bar.offsetWidth, height: bar.offsetHeight };
      const { cells } = engine;
      const at =
        box &&
        engine.selection.editing === undefined &&
        cells !== 'writing' &&
        !document.activeElement?.closest('.writing-line')
          ? placeBar(box, engine.view, engine.viewport, size, over)
          : undefined;
      const wanted = at
        ? `${String(at.left)} ${String(at.top)} ${String(PINS.length)} ${cells ?? ''}`
        : '';
      const last = placed.current;
      placed.current = { wanted, frames: wanted === last.wanted ? last.frames + 1 : 0 };

      // At rest nothing is read nor written
      if (placed.current.frames > SETTLING_FRAMES && bar.style.left !== '') {
        return;
      }

      const clear = at && clearOf(at, size, boxesIn(bar, document.querySelectorAll('.screen-bar')));
      const left =
        at && clear !== undefined && PINS.length > 0
          ? besidePins(
              { left: at.left, top: clear },
              size,
              boxesIn(bar, PINS),
              engine.viewport.width,
            )
          : at?.left;
      const top =
        clear !== undefined && left !== undefined && cells !== undefined
          ? apartFrom({ left, top: clear }, size, boxesIn(bar, document.querySelectorAll(CELLS)))
          : clear;
      bar.style.left = left !== undefined && top !== undefined ? `${String(left)}px` : '-999px';
      bar.style.top = `${String(top ?? 0)}px`;
    },
    [box, engine, over],
  );

  if (!state || !box || playing || draft || ('kind' in state && state.kind === 'pencil')) {
    return null;
  }

  return (
    <TryColourContext value={engine.tryColour}>
      <RestyleContext.Provider value={actions.onStyle ?? ignore}>
        <EditEachContext.Provider value={actions.onEditEach}>
          <CropContext.Provider value={actions.onCrop}>
            {desk ? (
              <databaseBar.Slot
                desk={desk}
                place={place}
                selection={state}
                actions={actions}
                onSettings={onSettings}
              />
            ) : (
              <Bar
                key={same ? barOf : chosen}
                items={[...itemsOf(state, actions), ...linkItem(state, actions)]}
                place={place}
                onSettings={onSettings}
              />
            )}
          </CropContext.Provider>
        </EditEachContext.Provider>
      </RestyleContext.Provider>
    </TryColourContext>
  );
}

// Whether two lists of keys are of the same objects, by the keys the page holds them by now, in any order: those
// baked first are listed last
function sameObjects({ editor }: BarEngine, before: string, after: string): boolean {
  const [was, now] = [before.split(' '), after.split(' ')];

  if (was.length !== now.length) {
    return false;
  }

  const held = new Set(was.map((key) => editor.keyNow(key)));
  return now.every((key) => held.has(editor.keyNow(key)));
}

// The boxes of what is chosen, an arrow's being that of its path
function* boxesOf({ selection, editor }: BarEngine): Generator<Box & { angle?: number }> {
  for (const key of selection.selected) {
    if (!isArrowKey(key)) {
      const fields = editor.fieldsOf(key);

      if (fields) {
        yield fields;
      }

      continue;
    }

    const path = editor.arrowRoute(key);

    for (let at = 0; path && at < path.count; at += 1) {
      yield { x: path.route[at * 2] ?? 0, y: path.route[at * 2 + 1] ?? 0, width: 0, height: 0 };
    }
  }
}

const Ring = ({ paint }: { paint: Common<number> }): ReactElement => (
  <span
    className="object-bar-dot ring"
    style={
      {
        '--ring': paint === 'mixed' ? '#8a909b' : cssOf(boardPaints.rgba(COLOR_ROW, paint)),
      } as object
    }
  />
);
const Path = ({ d }: { d: string }): ReactElement => <PathIcon d={d} size={18} />;

/**
 * linkItem
 *
 * Args:    state: what is chosen; actions: the panel's
 * Returns: the copy of its link, last in its bar, for one object alone (item 26)
 */
const linkItem = (state: ShownInspector, { onCopyLink }: InspectorActions): BarItem[] =>
  onCopyLink && !('kind' in state) && state.count === 1 && state.locked !== true
    ? [{ label: 'Copy the link', face: <LinkIcon />, press: onCopyLink }]
    : [];

/**
 * itemsOf
 *
 * Args:    state: what is chosen; actions: the panel's
 * Returns: its bar's settings, by its kind, five at most
 */
export function itemsOf(state: ShownInspector, actions: InspectorActions): BarItem[] {
  const edit = actions.onEdit;

  if ('locked' in state && state.locked === true) {
    return [{ label: 'Unlock (Ctrl+Shift+L)', face: <LockIcon />, press: actions.onLock }];
  }

  const colour = (title: string, paint: Common<number>): ReactNode => (
    <Section title={title}>
      <Swatches {...colourOf(paint, edit)} />
    </Section>
  );

  if ('kind' in state) {
    return state.kind === 'pencil'
      ? []
      : [
          {
            label: 'Stroke',
            face: <Ring paint={state.color} />,
            card: <ArrowStroke state={state} edit={edit} />,
          },
          {
            label: 'Path and ends',
            face: <Path d={PATHS.elbow} />,
            card: <ArrowPath state={state} edit={edit} />,
          },
        ];
  }

  if (state.strokes) {
    return [
      {
        label: 'Stroke',
        face: <Ring paint={state.color} />,
        card: (
          <StrokePanel
            color={state.color}
            width={state.strokeWidth}
            kind={state.strokeKind}
            edit={edit}
          />
        ),
      },
    ];
  }

  const fill: BarItem = {
    label: 'Fill',
    face: <Dot row={FILL_ROW} paint={state.fill} />,
    card: <FillSection state={state} edit={edit} onPicture={actions.onPictureFill} />,
  };
  const stroke: BarItem = {
    label: 'Stroke',
    face: <Ring paint={state.strokeColor} />,
    card: <StrokeSection state={state} edit={edit} />,
  };
  const text: BarItem = {
    label: 'Text',
    face: <Path d={PATHS.text} />,
    card: <TextSection state={state} edit={edit} onStyle={actions.onStyle} />,
  };
  const align: BarItem[] =
    state.count > 1
      ? [
          {
            label: 'Align',
            face: <Path d={PATHS.alignCentre} />,
            card: <AlignSection actions={actions} />,
          },
          ...(actions.onTidy
            ? [{ label: 'Tidy up', face: <TidyIcon />, press: actions.onTidy }]
            : []),
        ]
      : [];

  if (state.tables) {
    const { cells } = state;
    return [
      ...align,
      ...(cells
        ? [
            {
              label: 'Cells',
              face: <Dot row={FILL_ROW} paint={cells.fill} />,
              card: <TableCells cells={cells} edit={edit} />,
            },
          ]
        : []),
      { ...text, card: <TableText state={state} edit={edit} /> },
      {
        label: 'Lines',
        face: <Ring paint={state.strokeColor} />,
        card: <TableLines state={state} edit={edit} />,
      },
    ];
  }

  if (state.images) {
    return [
      ...align,
      ...(actions.onCrop && state.looks?.crop === 'yes'
        ? [{ label: 'Crop', face: <Path d={PATHS.frame} />, press: actions.onCrop }]
        : []),
      stroke,
    ];
  }

  if (state.icons) {
    return [
      ...align,
      {
        label: 'Colour',
        face: <Dot row={COLOR_ROW} paint={state.color} />,
        card: colour('Colour', state.color),
      },
      ...(state.count === 1
        ? [{ label: 'Replace icon…', face: <ICONS.replace />, press: actions.onReplaceIcon }]
        : []),
    ];
  }

  if (state.cards) {
    return [
      ...align,
      ...(state.portal > 0
        ? [
            {
              label: 'Open page',
              face: <ICONS.openPage />,
              press: () => {
                actions.onPortal?.('open');
              },
            },
          ]
        : []),
      fill,
    ];
  }

  if (state.texts) {
    return [...align, text];
  }

  if (state.frames) {
    return [
      ...align,
      fill,
      stroke,
      {
        label: 'Layout',
        face: <Path d={PATHS.pageCard} />,
        card: (
          <AutoLayoutSection
            layout={state.layout}
            more={state.layoutMore}
            width={state.width}
            edit={edit}
          />
        ),
      },
    ];
  }

  return [
    ...align,
    fill,
    ...(state.notes ? [] : [stroke]),
    text,
    ...(state.boxes && state.count === 1
      ? [
          {
            label: 'Shape',
            face: <Path d={PATHS.rectangle} />,
            card: <ShapeSection state={state} edit={edit} />,
          },
        ]
      : []),
  ];
}
