// The inspector (docs/specs/inspector-figma.md): the head of what is selected (its icon, its name
// and its kind), then the panel of its kind, one file each (box.tsx, note.tsx, text.tsx,
// frame.tsx, picture.tsx, icon.tsx, stroke.tsx, arrow.tsx, card.tsx, mixed.tsx), Align and
// Distribute first for two bricks or more, Arrange last. Sections read as Figma's do: their
// controls are the shared ones of controls.tsx, the sections several kinds share in sections.tsx.
// The shell's panel (shell/inspector-panel.tsx) draws it, or the page's panel (page.tsx) when
// nothing is selected. A press keeps the keyboard where it is (an open text stays open), but a
// field's; Escape gives it back to the board.
import type { ReactElement, ReactNode } from 'react';
import { SHAPE_NOTE } from '@applied/contracts/brick';
import { SHAPE_FORMS } from '../../board/inspector-edits.js';
import type { ShownInspector } from '../../board/inspector-state.js';
import {
  ElbowArrowIcon,
  FrameIcon,
  IconsIcon,
  ImageIcon,
  LineIcon,
  NoteIcon,
  PencilIcon,
  TextIcon,
  SmallTableIcon,
} from '../action-icons.js';
import { PageIcon } from '../page-icon.js';
import { useSimplified } from '../shell/mode.js';
import { SelectionIcon } from '../shell/panel-icons.js';
import { AdvancedLine, advancedInUse } from './advanced.js';
import { ArrowPanel } from './arrow.js';
import { BoxPanel, FORM_ICONS } from './box.js';
import { TablePanel } from './table.js';
import { CardPanel } from './card.js';
import { keepKeyboard } from './controls.js';
import { FramePanel } from './frame.js';
import { PanelHead } from './head.js';
import { IconPanel } from './icon.js';
import { MixedPanel } from './mixed.js';
import { NotePanel } from './note.js';
import { PicturePanel } from './picture.js';
import { selectionTab } from './selection-tab.js';
import {
  AlignSection,
  ArrangeSection,
  LockedSection,
  type InspectorActions,
  type PanelProps,
} from './sections.js';
import { CropContext, EditEachContext, RestyleContext } from './restyle.js';
import { StrokePanel } from './stroke.js';
import { PlaySections, usePlayInUse } from './play-sections.js';
import { TextPanel } from './text.js';

export type { InspectorActions } from './sections.js';
export { ORDER_ENTRIES } from './sections.js';

// Where there is no board, as in a panel's test
const ignore = (): void => undefined;

/**
 * InspectorProps
 *
 * Usage:  the inspector's props: what is selected, and its actions; prefab: the Prefab section
 * (docs/specs/variables-and-prefabs.md), shown under the head when the selection is a prefab's, in
 * Advanced alone; prefabInUse: whether the selection is a prefab's, counted on Simplified's last line.
 */
export interface InspectorProps extends InspectorActions {
  state: ShownInspector;
  onHide?: (() => void) | undefined;
  /** The selection's Colours section (docs/specs/variables-and-prefabs.md, item 16). */
  colours?: ReactNode;
  /** The formula of the block selected (docs/specs/formulas.md, step 3), in both modes. */
  formula?: ReactNode;
  prefab?: ReactNode;
  prefabInUse?: boolean;
}

/**
 * selectionHead
 *
 * Args:    state: what is selected
 * Returns: the panel's heading for it and its kind, under it: "3 objects" and "Selection" for
 *          several, the brick's name (else its kind) and its kind ("Rectangle", "Arrow") for one,
 *          "Pen" and "Next stroke" while the Pencil is held
 */
export function selectionHead(state: ShownInspector): { name: string; kind: string } {
  if ('kind' in state && state.kind === 'pencil') {
    return { name: 'Pen', kind: 'Next stroke' };
  }

  const tab = selectionTab(state);

  if (state.count > 1) {
    return {
      name: `${String(state.count)} objects`,
      kind: tab === 'Group' ? 'Group' : 'Selection',
    };
  }

  const name = 'name' in state ? state.name?.split('\n')[0]?.trim() : undefined;
  // A box is told by its shape, as its picker names it
  const form =
    tab === 'Shape' && 'form' in state && typeof state.form === 'number'
      ? SHAPE_FORMS[state.form]?.name
      : undefined;
  const kind = form ?? tab;
  return { name: name === undefined || name === '' ? kind : name, kind };
}

// The head's icon: the kind's, the shape's for a box
function HeadIcon({ state }: { state: ShownInspector }): ReactElement {
  if ('kind' in state) {
    return state.kind === 'pencil' ? (
      <PencilIcon />
    ) : state.lines ? (
      <LineIcon />
    ) : (
      <ElbowArrowIcon />
    );
  }

  if (state.count > 1) {
    return <SelectionIcon />;
  }

  const Form = typeof state.form === 'number' && state.form >= 0 ? FORM_ICONS[state.form] : null;

  return state.images ? (
    <ImageIcon />
  ) : state.icons ? (
    <IconsIcon />
  ) : state.tables ? (
    <SmallTableIcon />
  ) : state.cards ? (
    <PageIcon size={16} />
  ) : state.strokes ? (
    <PencilIcon />
  ) : state.frames ? (
    <FrameIcon />
  ) : state.texts ? (
    <TextIcon />
  ) : state.notes ? (
    <NoteIcon />
  ) : Form ? (
    <Form />
  ) : (
    <SelectionIcon />
  );
}

/**
 * Inspector
 *
 * Args:
 *   - state:  what the bricks selected have
 *   - onEdit: called with the property set and its value
 *   - onMoveToPage, onDelete: Arrange's actions (Duplicate is the fixed bar's)
 *   - onOrder: a command of the Order menu chosen; orderable: which would change something,
 *              read when the menu opens
 *   - onGroup: Group or Ungroup pressed (docs/specs/groups.md)
 *   - onLock: Lock or Unlock pressed (docs/specs/lock.md)
 *   - onOriginalProportions: a picture's Original proportions pressed (docs/specs/images.md)
 *   - onReplaceIcon: an icon's Replace pressed (docs/specs/icon-library.md)
 *   - onPortal: Open page pressed (docs/specs/notebook.md, item 6)
 *   - onAlign, onDistribute: an alignment pressed, for two bricks or more
 *   - onDone: Escape pressed, the keyboard to give back to the board
 *   - onHide: the header's button that hides the panel pressed
 *   - colours: the selection's Colours section, drawn after the kind's panel
 *   - formula: the formula of the block selected alone, drawn under the head
 *
 * Returns: the head, then the kind's panel, the Colours and Arrange; in Simplified, the line that opens Advanced
 *          last (docs/specs/layers-and-modes.md, item 7)
 */
export function Inspector({
  state,
  onHide,
  colours,
  formula,
  prefab,
  prefabInUse = false,
  ...actions
}: InspectorProps): ReactElement {
  const simplified = useSimplified();
  const playInUse = usePlayInUse();
  const locked = 'locked' in state && state.locked === true;
  const pencil = 'kind' in state && state.kind === 'pencil';
  const head = selectionHead(state);
  const edit = actions.onEdit;
  const several = !locked && !('kind' in state) && state.count > 1;

  let panel: ReactElement;

  if (locked) {
    panel = <LockedSection onLock={actions.onLock} />;
  } else if ('kind' in state) {
    panel =
      state.kind === 'arrows' ? (
        <ArrowPanel state={state} edit={edit} />
      ) : (
        <StrokePanel color={state.color} width={state.width} kind={state.strokeKind} edit={edit} />
      );
  } else {
    const props: PanelProps = { state, edit, actions };
    panel = state.images ? (
      <PicturePanel {...props} />
    ) : state.icons ? (
      <IconPanel {...props} />
    ) : state.tables ? (
      <TablePanel {...props} />
    ) : state.cards ? (
      <CardPanel {...props} />
    ) : state.strokes ? (
      <StrokePanel
        color={state.color}
        width={state.strokeWidth}
        kind={state.strokeKind}
        edit={edit}
      />
    ) : state.frames ? (
      <FramePanel {...props} />
    ) : state.texts ? (
      <TextPanel {...props} />
    ) : state.shape === SHAPE_NOTE ? (
      <NotePanel {...props} />
    ) : state.boxes ? (
      <BoxPanel {...props} />
    ) : (
      <MixedPanel {...props} />
    );
  }

  return (
    <div
      className="shell-insp-body"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          actions.onDone();
        }
      }}
      onMouseDown={keepKeyboard}
    >
      <PanelHead icon={<HeadIcon state={state} />} {...head} onHide={onHide} />
      {/* A prefab's section, in Advanced alone as Play's: Simplified is a plain whiteboard
          (docs/specs/variables-and-prefabs.md, item 34) */}
      {!simplified && prefab}
      {!locked &&
        (!('kind' in state) || state.kind === 'arrows') &&
        'count' in state &&
        state.count === 1 &&
        formula}
      {several && <AlignSection actions={actions} />}
      <RestyleContext.Provider value={actions.onStyle ?? ignore}>
        <EditEachContext.Provider value={actions.onEditEach}>
          <CropContext.Provider value={actions.onCrop}>{panel}</CropContext.Provider>
        </EditEachContext.Provider>
      </RestyleContext.Provider>
      {!locked && !pencil && colours}
      {/* A link, a scroll, a stay (docs/specs/variables-and-prefabs.md, step 5): one object alone, in
          Advanced */}
      {!simplified && !locked && !('kind' in state) && state.count === 1 && <PlaySections />}
      {!pencil && <ArrangeSection state={state} locked={locked} actions={actions} />}
      {simplified && !locked && !pencil && (
        <AdvancedLine count={advancedInUse(state) + playInUse + (prefabInUse ? 1 : 0)} />
      )}
    </div>
  );
}
