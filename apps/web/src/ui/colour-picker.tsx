// Any colour for a fill or a colour (docs/specs/free-values.md, item 1): the colour variables
// first, the page's own under its name (docs/specs/variables-and-prefabs.md, item 11); under the theme's
// swatches, the board's own colours ("On this board"), then + opens a picker: a saturation and
// value square, a hue slider, an opacity slider, the colour's hex and a pipette that takes any colour
// seen in the window (docs/specs/variables-and-prefabs.md, item 8). A colour is applied when the
// pointer is released or the hex is entered, numbered by the server first, so the page and the
// board hold the same id; the board then offers it first for the next brick.
import { hexOf, parseHex } from '@applied/contracts/brick';
import {
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { registerColour } from '../api/client.js';
import type { Variable } from '../api/variables.js';
import { boardPaints, COLOR_ROW, FILL_ROW } from '../board/palette-glsl.js';
import { boardVariables, groupOf } from '../board/variables.js';
import { usePageDesign } from './page-design.js';
import { pickColour, takePicked } from './pipette.js';

// A colour as the picker edits it: hue (0 to 360), saturation and value (0 to 1), alpha (0 to 1)
interface Hsva {
  h: number;
  s: number;
  v: number;
  a: number;
}

/**
 * hsvaOf
 *
 * Args:    rgba: a colour, 0xRRGGBBAA
 * Returns: its hue, saturation, value and alpha
 */
export function hsvaOf(rgba: number): Hsva {
  const r = (rgba >>> 24) / 255;
  const g = ((rgba >>> 16) & 0xff) / 255;
  const b = ((rgba >>> 8) & 0xff) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;

  if (d > 0) {
    h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  }

  return { h: (h * 60 + 360) % 360, s: max === 0 ? 0 : d / max, v: max, a: (rgba & 0xff) / 255 };
}

/**
 * rgbaOf
 *
 * Args:    colour: a hue, saturation, value and alpha
 * Returns: it as 0xRRGGBBAA
 */
export function rgbaOf({ h, s, v, a }: Hsva): number {
  const channel = (n: number): number => {
    const k = (n + h / 60) % 6;
    return Math.round((v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255);
  };

  return ((channel(5) << 24) | (channel(3) << 16) | (channel(1) << 8) | Math.round(a * 255)) >>> 0;
}

// The board's own colours, read again when one is added
function useBoardColours(): [number, number][] {
  const revision = useSyncExternalStore(
    (listener) => boardPaints.subscribe(listener),
    () => boardPaints.revision,
  );
  // The revision names the colours: read again when it changes
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => boardPaints.colours(), [revision]);
}

/**
 * usePaint
 *
 * Args:    row: the palette's row; onPick: called with a paint once it is the board's
 * Returns: what applies any colour as a paint of that row, and why the last one was not kept
 */
export function usePaint(
  row: number,
  onPick: (paint: number) => void,
): { apply: (rgba: number) => void; error: string | undefined } {
  const [error, setError] = useState<string | undefined>(undefined);

  // A colour applied: the theme's index when it is one, else the board's id, numbered first
  const apply = useCallback(
    (rgba: number) => {
      const theme = Array.from({ length: 8 }, (_, index) => index).find(
        (index) => boardPaints.rgba(row, index) === rgba,
      );

      if (theme !== undefined) {
        onPick(theme);
        return;
      }

      const known = boardPaints.idOf(rgba);

      if (known !== undefined) {
        onPick(known);
        return;
      }

      registerColour(rgba).then(
        (id) => {
          boardPaints.add(id, rgba);
          setError(undefined);
          onPick(id);
        },
        (reason: unknown) => {
          setError(reason instanceof Error ? reason.message : 'This colour was not kept.');
        },
      );
    },
    [onPick, row],
  );

  return { apply, error };
}

/**
 * PageColours
 *
 * Args:    row: the palette's row the paint is drawn from; field: 'fill' or 'color'; value: the
 *          selection's paint, or 'mixed'; onPick: called with a paint once it is the board's;
 *          nameOf: a button's name from its colour's, the field's before it by default
 * Returns: the colour variables first (docs/specs/variables-and-prefabs.md, item 11): the page's
 *          own under the page's name, then the project's others; nothing when there are none
 * Purpose: a variable picked is its colour's paint: the brick follows it when it changes. Without a
 *          board (a panel drawn alone), the page's list is offered as plain colours.
 */
export function PageColours({
  row,
  field,
  value,
  onPick,
  nameOf = (name) => `${field === 'fill' ? 'Fill' : 'Colour'} ${name}`,
}: {
  row: number;
  field: 'fill' | 'color';
  value: number | 'mixed';
  onPick: (paint: number) => void;
  nameOf?: (name: string) => string;
}): ReactElement | null {
  const design = usePageDesign();
  const { title } = design;
  const { apply, error } = usePaint(row, onPick);
  const variables = useSyncExternalStore(
    (listener) => boardVariables.subscribe(listener),
    () => boardVariables.all(),
  );
  const shown = title === '' ? 'This page' : title;
  const held = value === 'mixed' ? undefined : boardPaints.rgba(row, value);
  const colourVariables = design.variables
    ? variables.filter((variable) => variable.colour !== undefined)
    : [];
  const own = colourVariables.filter((variable) => variable.page === design.page);
  const others = colourVariables.filter((variable) => variable.page !== design.page);
  // Without a board: the page's list, as plain colours
  const plain = design.variables ? [] : design.colours;

  if (own.length + others.length + plain.length === 0) {
    return null;
  }

  const swatch = (variable: Variable, name: string): ReactElement => (
    <button
      key={variable.id}
      type="button"
      aria-label={nameOf(name)}
      aria-pressed={value === variable.colour}
      title={`${variable.name} · ${hexOf(variable.rgba ?? 0).slice(1)}`}
      style={{ background: boardPaints.css(row, variable.colour ?? 0) }}
      onClick={() => {
        if (variable.colour !== undefined) {
          onPick(variable.colour);
        }
      }}
    />
  );

  return (
    <div className="colour-page">
      {(own.length > 0 || plain.length > 0) && (
        <>
          <span className="colour-page-title" aria-hidden="true">
            {shown}
          </span>
          <div role="group" aria-label={`Colours of ${shown}`} className="insp-swatches">
            {own.map((variable) => swatch(variable, groupOf(variable.name).own))}
            {plain.map(({ name, rgba }, index) => (
              <button
                // Two of them may have the same name and value: their place tells them apart
                key={index}
                type="button"
                aria-label={nameOf(name)}
                aria-pressed={held === rgba}
                title={`${name} · ${hexOf(rgba).slice(1)}`}
                style={{ background: cssOf(rgba) }}
                onClick={() => {
                  apply(rgba);
                }}
              />
            ))}
          </div>
        </>
      )}
      {others.length > 0 && (
        <>
          <span className="colour-page-title" aria-hidden="true">
            Variables
          </span>
          <div role="group" aria-label="Colour variables" className="insp-swatches">
            {others.map((variable) => swatch(variable, variable.name))}
          </div>
        </>
      )}
      {error !== undefined && (
        <p role="alert" className="colour-error">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * CustomColours
 *
 * Args:    field: 'fill' or 'color'; value: the selection's paint (an index, or 'mixed');
 *          onPick: called with a paint once it is the board's
 * Returns: the board's own colours and the picker that adds one
 */
export function CustomColours({
  field,
  value,
  onPick,
}: {
  field: 'fill' | 'color';
  value: number | 'mixed';
  onPick: (paint: number) => void;
}): ReactElement {
  const own = useBoardColours();
  const [open, setOpen] = useState(false);
  const row = field === 'fill' ? FILL_ROW : COLOR_ROW;
  const { apply, error } = usePaint(row, onPick);
  const name = field === 'fill' ? 'Fill' : 'Colour';

  return (
    <div className="colour-custom">
      <div role="group" aria-label={`${name}: on this board`} className="inspector-dots">
        {own.map(([id, rgba]) => (
          <button
            key={id}
            type="button"
            aria-label={`${name} ${hexOf(rgba)}`}
            title={hexOf(rgba)}
            aria-pressed={value === id}
            style={{ background: boardPaints.css(row, id) }}
            onClick={() => {
              onPick(id);
            }}
          />
        ))}
        <button
          type="button"
          className="colour-add"
          aria-label={`Any ${name.toLowerCase()}`}
          title="Any colour"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          +
        </button>
      </div>
      {open && (
        <ColourPicker
          name={name}
          start={value === 'mixed' ? 0x3366d6ff : boardPaints.rgba(row, value)}
          onApply={apply}
          onVariable={(variable) => {
            if (variable.colour !== undefined) {
              onPick(variable.colour);
            }
          }}
        />
      )}
      {error !== undefined && (
        <p role="alert" className="colour-error">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * ColourPicker
 *
 * Args:    name: what it colours; start: the colour it opens on; onApply: called with a colour once
 *          its choice is let go; onLive: called with each colour while it is dragged, to show it
 *          before it is kept (docs/specs/variables-and-prefabs.md, item 17); onVariable: called with
 *          the variable the pipette took, to follow it (item 8), left out where none can be followed;
 *          opaque: whether a colour has no opacity (a page's background)
 * Returns: the picker: the square, the hue, the opacity, the hex and the pipette
 */
export function ColourPicker({
  name,
  start,
  onApply: applied,
  onLive,
  onVariable,
  opaque = false,
}: {
  name: string;
  start: number;
  onApply: (rgba: number) => void;
  onLive?: ((rgba: number) => void) | undefined;
  onVariable?: ((variable: Variable) => void) | undefined;
  opaque?: boolean;
}): ReactElement {
  const onApply = (rgba: number): void => {
    applied(opaque ? (rgba | 0xff) >>> 0 : rgba);
  };
  const live = (next: Hsva): void => {
    const rgba = rgbaOf(next);
    onLive?.(opaque ? (rgba | 0xff) >>> 0 : rgba);
  };
  const { page } = usePageDesign();
  const [colour, setColour] = useState<Hsva>(() => hsvaOf(start));
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const square = useRef<HTMLDivElement>(null);
  const rgba = rgbaOf(colour);
  const hex = hexOf(rgba);

  const pick = (event: PointerEvent<HTMLDivElement>): Hsva => {
    const box = square.current?.getBoundingClientRect();

    if (box === undefined || box.width === 0 || box.height === 0) {
      return colour;
    }

    const s = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    const v = 1 - Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
    const next = { ...colour, s, v };
    setColour(next);
    live(next);

    return next;
  };

  const enter = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter') {
      return;
    }

    const parsed = parseHex(typed ?? hex);

    if (parsed !== undefined) {
      setColour(hsvaOf(parsed));
      setTyped(undefined);
      onApply(parsed);
    }
  };

  return (
    <div className="colour-picker" role="group" aria-label={`${name} picker`}>
      <div
        ref={square}
        className="colour-square"
        role="slider"
        aria-label="Saturation and brightness"
        aria-valuetext={hex}
        aria-valuenow={Math.round(colour.s * 100)}
        tabIndex={0}
        style={{ backgroundColor: `hsl(${String(colour.h)}, 100%, 50%)` }}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          pick(event);
        }}
        onPointerMove={(event) => {
          if (event.buttons !== 0) {
            pick(event);
          }
        }}
        onPointerUp={(event) => {
          onApply(rgbaOf(pick(event)));
        }}
      >
        <span
          className="colour-knob"
          style={{ left: `${String(colour.s * 100)}%`, top: `${String((1 - colour.v) * 100)}%` }}
        />
      </div>
      <input
        type="range"
        className="colour-hue"
        aria-label="Hue"
        min={0}
        max={359}
        value={Math.round(colour.h)}
        onChange={(event) => {
          const next = { ...colour, h: Number(event.target.value) };
          setColour(next);
          live(next);
        }}
        onPointerUp={() => {
          onApply(rgba);
        }}
        onKeyUp={() => {
          onApply(rgba);
        }}
      />
      {!opaque && (
        <input
          type="range"
          className="colour-alpha"
          aria-label="Opacity"
          min={0}
          max={100}
          value={Math.round(colour.a * 100)}
          style={{
            backgroundImage: `linear-gradient(to right, transparent, ${hexOf((rgba | 0xff) >>> 0)})`,
          }}
          onChange={(event) => {
            const next = { ...colour, a: Number(event.target.value) / 100 };
            setColour(next);
            live(next);
          }}
          onPointerUp={() => {
            onApply(rgba);
          }}
          onKeyUp={() => {
            onApply(rgba);
          }}
        />
      )}
      <div className="colour-hex">
        <span className="colour-chip" style={{ background: cssOf(rgba) }} />
        <input
          type="text"
          aria-label="Hex"
          spellCheck={false}
          value={typed ?? hex}
          onChange={(event) => {
            setTyped(event.target.value);
          }}
          onKeyDown={enter}
          onBlur={() => {
            setTyped(undefined);
          }}
        />
        {!opaque && <span className="colour-alpha-value">{Math.round(colour.a * 100)} %</span>}
        <button
          type="button"
          className="colour-pipette"
          aria-label="Pick a colour from the screen"
          title="Pick a colour from the screen"
          onClick={() => {
            void pickColour().then((pick) => {
              if (!pick) {
                return;
              }

              takePicked(
                pick,
                page,
                (seen) => {
                  // Its opacity kept, as the hex keeps it
                  const taken = opaque ? seen : ((seen & ~0xff) | (rgba & 0xff)) >>> 0;
                  setColour(hsvaOf(taken));
                  onApply(taken);
                },
                // A variable has its own opacity
                onVariable &&
                  ((variable) => {
                    setColour(hsvaOf(boardPaints.rgba(FILL_ROW, variable.colour ?? 0)));
                    onVariable(variable);
                  }),
              );
            });
          }}
        >
          <PipetteIcon />
        </button>
      </div>
    </div>
  );
}

// The pipette: a dropper, its bulb up and right
const PipetteIcon = (): ReactElement => (
  <svg
    aria-hidden="true"
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={1.8}
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M14 6l4 4M12.5 7.5l-8 8V20h4.5l8-8M15 4.5a2.1 2.1 0 013 0l1.5 1.5a2.1 2.1 0 010 3L17 11l-4-4z" />
  </svg>
);

/**
 * cssOf
 *
 * Args:    rgba: a colour, 0xRRGGBBAA
 * Returns: it as CSS writes it, its alpha kept
 */
export function cssOf(rgba: number): string {
  return `rgba(${String(rgba >>> 24)}, ${String((rgba >>> 16) & 0xff)}, ${String((rgba >>> 8) & 0xff)}, ${((rgba & 0xff) / 255).toFixed(3)})`;
}
