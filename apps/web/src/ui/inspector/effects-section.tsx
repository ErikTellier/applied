// The Effects section (docs/specs/inspector-looks.md, items 9 to 12), Advanced's alone: the shadows and
// the blurs of the bricks selected as one list, the highest first, as Figma's. A row says what its
// effect is and opens its settings; its grip drags it to another place, by the arrows too.
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import {
  MAX_EFFECT_BLUR,
  MAX_EFFECT_OFFSET,
  MAX_EFFECTS,
  MAX_SPREAD,
  MIN_EFFECT_OFFSET,
  MIN_SPREAD,
} from '@applied/contracts/style-more';
import { effectsEdit, isShade, type EffectItem } from '../../board/effect-edits.js';
import { effectItems, kindsLeft, moved, presetItem, withKind } from '../../board/effect-list.js';
import type { EffectKind } from '../../board/effect-kinds.js';
import type { InspectorState } from '../../board/inspector-state.js';
import { boardPaints, COLOR_ROW } from '../../board/palette-glsl.js';
import { FIRST_PRESET, SHADOW_PRESETS } from '../../board/shadow-edits.js';
import { SlidersIcon } from '../icons.js';
import {
  ColourRow,
  IconButton,
  ICONS,
  MenuField,
  MinusIcon,
  NumberField,
  PlusIcon,
  Row,
  Section,
  shownNumber,
  Spacer,
  type MenuEntry,
} from './controls.js';
import { useSimplified } from '../shell/mode.js';
import { COLORS, type InspectorActions } from './shared.js';

const NAMES: Record<EffectKind, string> = {
  drop: 'Drop shadow',
  inner: 'Inner shadow',
  layer: 'Layer blur',
  background: 'Background blur',
};

/**
 * EffectsSection
 *
 * Args:    state: the panel's; actions: the engine's
 * Returns: the effects of the bricks selected, a press giving them all the list it makes
 */
export function EffectsSection({
  state,
  actions,
}: {
  state: InspectorState;
  actions: InspectorActions;
}): ReactElement {
  return (
    <EffectsList
      state={state}
      set={(list) => {
        actions.onPainted?.(effectsEdit(list));
      }}
    />
  );
}

/**
 * EffectsList
 *
 * Args:    state: the panel's; set: gives the bricks selected a list
 * Returns: the effects: + in its title gives a drop shadow over the others, the Medium one, or alone
 *          in their place when the bricks differ; a row each. Nothing for bricks that take none, nor
 *          in Simplified
 */
export function EffectsList({
  state,
  set,
}: {
  state: InspectorState;
  set: (list: readonly EffectItem[]) => void;
}): ReactElement | null {
  const { effects } = state;
  const simplified = useSimplified();
  // The row whose settings are open, by its place in the list; one alone always is
  const [open, setOpen] = useState<number | undefined>(undefined);
  const rows = useRef<HTMLDivElement>(null);
  const [dragged, setDragged] = useState<{ from: number; to: number } | undefined>(undefined);

  if (!effects || simplified) {
    return null;
  }

  const mixed = effects.list === 'mixed';
  const items =
    effects.list === 'mixed'
      ? []
      : effectItems(effects.list, (paint) => boardPaints.rgba(COLOR_ROW, paint));
  const change = (next: readonly EffectItem[]): void => {
    set(next);
  };
  const move = (from: number, to: number): void => {
    if (to !== from && to >= 0 && to < items.length) {
      change(moved(items, from, to));
      setOpen(open === from ? to : undefined);
    }
  };
  // The place in the list of the row under the pointer, the highest effect first
  const placeAt = (y: number): number => {
    const boxes = [...(rows.current?.children ?? [])].map((row) => row.getBoundingClientRect());
    const under = boxes.findIndex((box) => y < box.bottom);
    return items.length - 1 - (under === -1 ? boxes.length - 1 : under);
  };
  const full = items.length >= MAX_EFFECTS;

  return (
    <Section
      title="Effects"
      actions={
        <IconButton
          label="Add an effect"
          icon={<PlusIcon />}
          disabled={full ? `${String(MAX_EFFECTS)} effects at most` : undefined}
          press={() => {
            change([...items, presetItem(FIRST_PRESET)]);
            setOpen(items.length);
          }}
        />
      }
    >
      {mixed && <p className="insp-muted insp-file">Mixed: + replaces them</p>}
      {items.length > 0 && (
        <div ref={rows} role="list" aria-label="Effects" className="insp-look-list">
          {items
            .map((item, at) => (
              <EffectRow
                key={at}
                item={item}
                name={nameOf(items, at)}
                kinds={kindsLeft(items, at, effects.kinds)}
                spread={effects.kinds.includes('inner')}
                open={items.length === 1 || open === at}
                fold={
                  items.length === 1
                    ? undefined
                    : () => {
                        setOpen(open === at ? undefined : at);
                      }
                }
                drop={dragged?.to === at && dragged.from !== at ? dragged.from < at : undefined}
                change={(next) => {
                  change(items.map((other, i) => (i === at ? next : other)));
                }}
                remove={() => {
                  change(items.filter((_, i) => i !== at));
                  setOpen(undefined);
                }}
                grip={{
                  onPointerDown: (event) => {
                    if (event.button === 0 && items.length > 1) {
                      event.currentTarget.setPointerCapture(event.pointerId);
                      setDragged({ from: at, to: at });
                    }
                  },
                  onPointerMove: (event) => {
                    if (dragged) {
                      setDragged({ from: dragged.from, to: placeAt(event.clientY) });
                    }
                  },
                  onPointerUp: () => {
                    if (dragged) {
                      move(dragged.from, dragged.to);
                      setDragged(undefined);
                    }
                  },
                  onPointerCancel: () => {
                    setDragged(undefined);
                  },
                  onKeyDown: (event) => {
                    const by = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : 0;

                    if (by !== 0) {
                      event.preventDefault();
                      event.stopPropagation();
                      move(at, at + by);
                    }
                  },
                }}
              />
            ))
            .reverse()}
        </div>
      )}
    </Section>
  );
}

// An effect's name among the list's: the second of a kind is numbered
function nameOf(items: readonly EffectItem[], at: number): string {
  const kind = items[at]?.kind ?? 'drop';
  const before = items.slice(0, at).filter((item) => item.kind === kind).length;

  return `${NAMES[kind]}${before === 0 ? '' : ` ${String(before + 1)}`}`;
}

interface GripEvents {
  onPointerDown: (event: PointerEvent<HTMLButtonElement>) => void;
  onPointerMove: (event: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
}

// An effect: its grip, its kind with what it says, its settings' button, its eye and −; its settings
// under them once open. `drop` says where a dragged row would go, over it (true) or under it
function EffectRow({
  item,
  name,
  kinds,
  spread,
  open,
  fold,
  drop,
  change,
  remove,
  grip,
}: {
  item: EffectItem;
  name: string;
  kinds: readonly EffectKind[];
  spread: boolean;
  open: boolean;
  fold: (() => void) | undefined;
  drop: boolean | undefined;
  change: (next: EffectItem) => void;
  remove: () => void;
  grip: GripEvents;
}): ReactElement {
  const hidden = item.hidden === true;
  const said = isShade(item)
    ? [item.x, item.y, item.blur].map(shownNumber).join(', ')
    : shownNumber(item.blur);
  const entries: MenuEntry[] = kinds.map((kind) => ({
    label: NAMES[kind],
    chosen: item.kind === kind,
    choose: () => {
      if (item.kind !== kind) {
        change(withKind(item, kind, FIRST_PRESET));
      }
    },
  }));

  // A shadow's presets
  if (isShade(item)) {
    SHADOW_PRESETS.forEach((preset, i) => {
      entries.push({
        label: preset.label,
        name: `${preset.label} shadow`,
        note: `${String(preset.x)}, ${String(preset.y)}, ${String(preset.blur)}`,
        apart: i === 0,
        choose: () => {
          change({ ...presetItem(preset, item.kind), ...(hidden ? { hidden } : {}) });
        },
      });
    });
  }

  return (
    <div
      role="listitem"
      aria-label={name}
      className={`insp-look${hidden ? ' insp-look-hidden' : ''}${
        drop === undefined ? '' : drop ? ' insp-look-over' : ' insp-look-under'
      }`}
    >
      <div className="insp-row insp-look-row">
        <button
          type="button"
          className="insp-grip"
          aria-label={`Move ${name}`}
          title="Drag to change the order (↑ ↓)"
          {...grip}
        >
          <ICONS.grip />
        </button>
        <MenuField
          label={name}
          value={said}
          face={
            <span>
              {NAMES[item.kind]} <span className="insp-muted">{said}</span>
            </span>
          }
          entries={entries}
        />
        {fold && (
          <IconButton
            label={`${name} settings`}
            icon={<SlidersIcon />}
            pressed={open}
            press={fold}
          />
        )}
        <IconButton
          label={`${hidden ? 'Show' : 'Hide'} ${name}`}
          icon={hidden ? <ICONS.eyeOff /> : <ICONS.eye />}
          press={() => {
            change({ ...item, hidden: !hidden });
          }}
        />
        <IconButton label={`Remove ${name}`} icon={<MinusIcon />} press={remove} />
      </div>
      {open && <EffectFields item={item} spread={spread} change={change} />}
    </div>
  );
}

// An effect's settings: a shadow's colour with its opacity, its offsets, its blur and its spread (an
// icon's silhouette takes none); a blur's blur
function EffectFields({
  item,
  spread,
  change,
}: {
  item: EffectItem;
  spread: boolean;
  change: (next: EffectItem) => void;
}): ReactElement {
  if (!isShade(item)) {
    return (
      <Row>
        <NumberField
          label="Blur"
          lead={<ICONS.blur />}
          value={item.blur}
          min={0}
          max={MAX_EFFECT_BLUR}
          wide
          set={(blur) => {
            change({ ...item, blur });
          }}
        />
        <Spacer />
      </Row>
    );
  }

  return (
    <>
      <ColourRow
        label="Shadow colour"
        field="color"
        value={item.color}
        hex={(item.rgba >>> 8).toString(16).padStart(6, '0').toUpperCase()}
        entries={COLORS}
        palette="Colours"
        prefix="Colour"
        set={(paint) => {
          const rgba = boardPaints.rgba(COLOR_ROW, paint);
          const alpha = rgba & 0xff;
          // An opaque colour keeps the shadow's opacity, one seen through brings its own
          change({
            ...item,
            color: paint,
            rgba: (rgba | 0xff) >>> 0,
            opacity: alpha === 0xff ? item.opacity : Math.round((alpha / 255) * 100),
          });
        }}
        opacity={{
          value: item.opacity,
          set: (opacity) => {
            change({ ...item, opacity });
          },
        }}
      />
      <Row>
        {(['x', 'y'] as const).map((axis) => (
          <NumberField
            key={axis}
            label={`Shadow ${axis.toUpperCase()}`}
            lead={axis.toUpperCase()}
            value={item[axis]}
            min={MIN_EFFECT_OFFSET}
            max={MAX_EFFECT_OFFSET}
            set={(value) => {
              change({ ...item, [axis]: value });
            }}
          />
        ))}
        <Spacer />
      </Row>
      <Row>
        <NumberField
          label="Shadow blur"
          lead={<ICONS.blur />}
          value={item.blur}
          min={0}
          max={MAX_EFFECT_BLUR}
          set={(blur) => {
            change({ ...item, blur });
          }}
        />
        {spread && (
          <NumberField
            label="Shadow spread"
            lead={<ICONS.spread />}
            value={item.spread}
            min={MIN_SPREAD}
            max={MAX_SPREAD}
            set={(value) => {
              change({ ...item, spread: value });
            }}
          />
        )}
        <Spacer />
      </Row>
    </>
  );
}
