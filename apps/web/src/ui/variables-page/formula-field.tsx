// The field where a value or a formula is typed, the same everywhere (docs/specs/formulas-for-people.md,
// items 1 to 8): in a block, in a page's cell, in the field that adds a line, in an inspector. The names and
// functions that fit the word typed are proposed under it, in the window's top layer so that nothing cuts
// them: Tab or a press takes one, Enter only once the arrows chose it. Inside a function its values are
// said. A formula is typed inside its drawing (docs/specs/plots-and-algebra.md, items 34 and 38): the line is still
// the field, unseen, and Ctrl+Shift+E shows it. An error waits for a pause: its part of the formula is then underlined, and the name a wrong one
// looks like is proposed. Where a value is expected, a press on one or an arrow key writes it, as in Excel
// (items 9 to 12): a value without a name is one piece, which the caret goes over. Enter, Escape and Tab are told to the page, which keeps or gives up what was typed.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import type { LineResult, Spot } from '../../api/lines.js';
import { asSeen, piecesIn, tidied, wholeRange } from '../../board/formula-pieces.js';
import {
  besideHole,
  boxWords,
  caretPlace,
  holesOf,
  leaves,
  outOf,
  overOrUnder,
  shapeKey,
  stepIn,
} from './drawn-caret.js';
import { expectsValue } from './expects.js';
import { Palette } from './palette.js';
import { SetView, type TypedIn } from './set-formula.js';
import { placeShape, shapeFor, type Shape } from './shapes.js';
import { SignDrawing } from './sign-drawing.js';
import {
  applyProposal,
  callAt,
  inSquare,
  proposals,
  used,
  type Choice,
  type Inside,
  type Proposal,
  type Row,
} from './proposals.js';

/** A piece of what is typed as it is drawn: its text, and its colour when it is a name read. */
interface Piece {
  text: string;
  colour?: string | undefined;
}

/** Where an arrow key points. */
export type Way = 'left' | 'right' | 'up' | 'down';

const WAYS: Readonly<Record<string, Way>> = {
  ArrowLeft: 'left',
  ArrowRight: 'right',
  ArrowUp: 'up',
  ArrowDown: 'down',
};

/**
 * FieldHandle
 *
 * Usage:  what a press outside the field does in it. write: a value put where one is expected, in place of
 *         the one just put, or after it when `more` (Ctrl, a drag); false when none is expected there. lists:
 *         whether the caret is in a function that takes as many values as wanted, a section's or a frame's.
 */
export interface FieldHandle {
  write: (text: string, more?: boolean) => boolean;
  lists: () => boolean;
  /** Whether the caret is in a list's square brackets (docs/specs/plots-and-algebra.md, item 23). */
  square: () => boolean;
}

/**
 * FormulaFieldProps
 *
 * Usage:  value: what is typed; choices: the names that may be read, or what gives them once the field
 * proposes some, left out for a text that is no formula; onChange: each key; onKey: Enter, Escape or Tab (with Shift) when the list does not take it;
 * onLeave: the keyboard gone elsewhere in the page (to what, if known), not to another window; label: what a reader names it;
 * placeholder: what it says empty; autoFocus: focused when shown, its text selected unless selectOnFocus is
 * false; pieces: what is typed with its names in colour; drawn: the last formula tried, set as on paper
 * over the line, which a press on one of its parts goes into; result: what it gives now, whose fault is
 * underlined; onSettled: told when a fault may be said, 1 s after the last key with the list closed, and
 * when it may not any more; handleRef: given what a press outside does in the field, while it has the
 * keyboard; onPoint: an arrow key pressed where a value is expected, given its way and whether it goes on from
 * the last one pointed at: what to write, undefined for nothing that way; palette: where the shapes of a formula are
 * shown, none when left out.
 */
export interface FormulaFieldProps {
  value: string;
  choices?: readonly Choice[] | (() => readonly Choice[]) | undefined;
  onChange: (value: string) => void;
  onKey: (key: 'Enter' | 'Escape' | 'Tab', back: boolean) => void;
  onLeave?: (to: Element | null) => void;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  selectOnFocus?: boolean;
  className?: string;
  testId?: string;
  pieces?: readonly Piece[];
  drawn?: { set?: string; spots?: Spot[] } | undefined;
  result?: LineResult | undefined;
  onSettled?: (settled: boolean) => void;
  handleRef?: RefObject<FieldHandle | undefined>;
  onPoint?: (way: Way, on: boolean) => string | undefined;
  palette?: 'above' | 'below' | undefined;
}

// How long after the last key a fault is said
const SETTLE_MS = 1000;
// The size of a formula set over its line, in CSS pixels
const SET_PX = 19;
// A line ended in a formula (Shift+Enter), which a field of one line shows by a sign
const BREAK = '⏎';

// Whether formulas are typed as text rather than inside their drawing, kept from one opening to the next
const AS_TEXT_KEY = 'applied.formula-as-text';

const keptAsText = (): boolean => {
  try {
    return localStorage.getItem(AS_TEXT_KEY) === '1';
  } catch {
    return false;
  }
};

const oneLine = (text: string): string => text.replaceAll('\n', BREAK);
const NO_SPOTS: readonly Spot[] = [];
const NOTHING: Proposal = { rows: [], start: 0, end: 0, ready: false };

/**
 * FormulaField
 *
 * Args:    props: FormulaFieldProps
 * Returns: the field, with what it proposes
 */
export function FormulaField({
  value,
  choices,
  onChange,
  onKey,
  onLeave,
  label,
  placeholder,
  autoFocus,
  selectOnFocus,
  className,
  testId,
  pieces,
  drawn,
  result,
  onSettled,
  handleRef,
  onPoint,
  palette,
}: FormulaFieldProps): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const under = useRef<HTMLSpanElement>(null);
  const [caret, setCaret] = useState(value.length);
  // The other end of what is selected: the caret's own place when nothing is
  const [selectedTo, setSelectedTo] = useState(value.length);
  const [asText, setAsText] = useState(keptAsText);
  // The row the arrows chose; none until they do
  const [chosen, setChosen] = useState<number | undefined>(undefined);
  const [closed, setClosed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [settledOn, setSettledOn] = useState<string | undefined>(value);
  // A name a press wrote is not one to look for
  const written = useRef(false);
  const opened = useRef(false);
  // Whether the arrow keys point: from the last letter typed until the caret is moved in the formula
  const points = useRef(selectOnFocus === false || value.trim() === '=');
  // What a press or an arrow key put last, the text being then this one: the next takes its place
  const pointed = useRef<{ start: number; end: number; text: string } | undefined>(undefined);
  const list = useId();
  const formula = choices !== undefined;
  // Something selected is to be moved or replaced: nothing is proposed for it
  const asked = focused && !closed && formula && selectedTo <= caret;
  const proposal = asked
    ? proposals(value, caret, typeof choices === 'function' ? choices() : choices)
    : NOTHING;
  const listed = proposal.rows.length > 0;
  const settled = !listed && settledOn === value;
  const inside = asked ? callAt(value, caret) : undefined;

  // A name found nowhere that looks like one: it is proposed in its place
  const [wrong, near] = (settled && focused ? result?.near : undefined) ?? [];
  const wrongAt = wrong === undefined ? -1 : value.lastIndexOf(wrong);
  const shown: Proposal =
    wrong !== undefined && near !== undefined && wrongAt >= 0
      ? {
          rows: [{ name: near, note: `instead of ${wrong}` }],
          start: wrongAt,
          end: wrongAt + wrong.length,
          ready: false,
        }
      : proposal;
  const { rows } = shown;
  const at = chosen ?? (shown.ready ? 0 : -1);

  useEffect(() => {
    if (listed) {
      return undefined;
    }

    const timer = setTimeout(() => {
      setSettledOn(value);
    }, SETTLE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [listed, value]);

  useEffect(() => {
    onSettled?.(settled);
    // Told when it changes, whatever function is given
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settled]);

  // Put as typed, so that the field's own Ctrl+Z takes it back
  const put = (start: number, end: number, text: string, after = start + text.length): void => {
    const field = input.current;

    if (!field) {
      return;
    }

    field.focus({ preventScroll: true });
    field.setSelectionRange(start, end);

    // Every browser keeps this command for editors, as nothing replaces it; a document without it is told
    const { execCommand } = document as { execCommand?: (...args: unknown[]) => boolean };
    const done =
      text === ''
        ? execCommand?.call(document, 'delete')
        : execCommand?.call(document, 'insertText', false, oneLine(text));

    if (!done) {
      onChange(value.slice(0, start) + text + value.slice(end));
    }

    setCaret(after);
    setSelectedTo(after);
    setChosen(undefined);

    if (done) {
      // At once: a key pressed before the next frame comes after what was put
      field.setSelectionRange(after, after);
    } else {
      requestAnimationFrame(() => {
        field.setSelectionRange(after, after);
      });
    }
  };

  const take = (row: Row): void => {
    if (row.shape) {
      const shape = shapeFor(value, shown.start, shown.end, row.shape);
      used(row.name);
      put(shape.start, shape.end, shape.text, shape.caret);
      return;
    }

    const next = applyProposal(value, shown, row);
    const name = next.text.slice(shown.start, next.text.length - (value.length - shown.end));
    // Its bracket closed too, so that the drawing shows the box to fill
    const closed = name.endsWith('(')
      ? shapeKey(
          value.slice(0, shown.start) + value.slice(shown.end),
          shown.start,
          shown.start,
          '(',
        )
      : undefined;
    const taken = closed ? `${name})` : name;

    if (row.put === undefined && row.lead !== true) {
      used(row.name);
    }

    put(shown.start, shown.end, taken, next.caret);
  };

  const takeShape = (shape: Shape): void => {
    const field = input.current;
    const from = field?.selectionStart ?? value.length;
    const next = placeShape(value, from, field?.selectionEnd ?? from, shape);
    points.current = true;
    put(next.start, next.end, next.text, next.caret);
  };

  // The last one put, while nothing was typed nor moved since
  const lastPut = (): { start: number; end: number } | undefined => {
    const last = pointed.current;
    const field = input.current;
    return last?.text === value &&
      field?.selectionStart === last.end &&
      field.selectionEnd === last.end
      ? last
      : undefined;
  };

  const write = (text: string, more = false): boolean => {
    const field = input.current;

    if (!field || !formula) {
      return false;
    }

    const last = lastPut();
    const start = last ? (more ? last.end : last.start) : (field.selectionStart ?? value.length);
    const end = last ? last.end : (field.selectionEnd ?? start);

    if (!last && !expectsValue(value, start)) {
      return false;
    }

    const typed = last && more ? `; ${text}` : text;
    written.current = true;
    pointed.current = {
      start: last ? last.start : start,
      end: start + typed.length,
      text: value.slice(0, start) + typed + value.slice(end),
    };
    put(start, end, typed);
    setClosed(true);
    return true;
  };

  useEffect(() => {
    if (!handleRef) {
      return undefined;
    }

    const own: FieldHandle = {
      write,
      lists: () => callAt(value, input.current?.selectionStart ?? value.length)?.of.more === true,
      square: () => inSquare(value, input.current?.selectionStart ?? value.length),
    };

    // The field the keyboard is in takes what is pressed; the only one does from another control of its card
    if (focused || handleRef.current === undefined) {
      handleRef.current = own;
    }

    return () => {
      if (handleRef.current === own) {
        handleRef.current = undefined;
      }
    };
  });

  const { set } = drawn ?? {};
  const spots = drawn?.spots ?? NO_SPOTS;
  // The drawing is the field, once there is one
  const inDrawing = !asText && formula && set !== undefined && value.includes('=');

  const moveTo = (at: number, from = at): void => {
    input.current?.setSelectionRange(
      Math.min(from, at),
      Math.max(from, at),
      at < from ? 'backward' : 'forward',
    );
    setCaret(Math.min(from, at));
    setSelectedTo(Math.max(from, at));
  };

  const showAsText = (shown: boolean): void => {
    setAsText(shown);

    try {
      localStorage.setItem(AS_TEXT_KEY, shown ? '1' : '0');
    } catch {
      // Full or refused: known until the field closes
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // The page's keys are not the field's
    event.stopPropagation();

    if (event.nativeEvent.isComposing) {
      return;
    }

    if (formula && event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'e') {
      event.preventDefault();
      showAsText(!asText);
      return;
    }

    const way = WAYS[event.key];
    const { selectionStart: from, selectionEnd: to } = event.currentTarget;
    const bare = !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
    // AltGr, with which many keyboards type a bracket or a power, is Ctrl and Alt
    const types = event.ctrlKey === event.altKey && !event.metaKey;

    if (formula && types && value.includes('=') && from !== null && to !== null) {
      const shape = shapeKey(value, from, to, event.key);

      if (shape) {
        event.preventDefault();
        points.current = true;

        if (shape.text === value.slice(shape.start, shape.end)) {
          moveTo(shape.caret);
        } else {
          put(shape.start, shape.end, shape.text, shape.caret);
        }

        return;
      }
    }

    if (way && bare && onPoint && points.current && chosen === undefined) {
      const last = lastPut();
      // What the arrows of the board bring is chosen in the list
      const listed = (way === 'up' || way === 'down') && rows.some(({ lead }) => lead === true);
      const text =
        from !== null && !listed && (last ?? (from === to && expectsValue(value, from)))
          ? onPoint(way, last !== undefined)
          : undefined;

      if (text !== undefined) {
        event.preventDefault();
        write(text);
        return;
      }

      // Nothing more that way: the last one stays
      if (last) {
        event.preventDefault();
        return;
      }
    }

    if (way === 'left' || way === 'right' || event.key === 'Home' || event.key === 'End') {
      points.current = false;
    }

    // A piece is gone over, and taken away, whole
    if (from !== null && from === to && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const back = event.key === 'Backspace' || (way === 'left' && !event.shiftKey);
      const on = event.key === 'Delete' || (way === 'right' && !event.shiftKey);
      const piece = piecesIn(value).find(
        ({ start, end }) => (back && end === from) || (on && start === from),
      );

      if (piece) {
        event.preventDefault();

        if (way) {
          const at = back ? piece.start : piece.end;
          event.currentTarget.setSelectionRange(at, at);
          setCaret(at);
        } else {
          put(piece.start, piece.end, '');
        }

        return;
      }
    }

    if (inDrawing && way && bare && from !== null && from === to) {
      const next =
        way === 'left' || way === 'right'
          ? stepIn(value, spots, from, way)
          : rows.length === 0
            ? overOrUnder(value, spots, from, way)
            : undefined;

      if (next !== undefined) {
        event.preventDefault();
        moveTo(next);
        return;
      }

      // Out of a denominator or a power, at the end: what comes next is beside it
      if (way === 'right' && leaves(value, spots, from)) {
        event.preventDefault();
        put(from, from, ' ');
        return;
      }
    }

    if (rows.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // The first press of ↓ chooses the row that stands out already
      const next = chosen === undefined ? (step > 0 ? 0 : rows.length - 1) : chosen + step;
      setChosen((next + rows.length) % rows.length);
      return;
    }

    // Typed in shapes: from one empty box to the next, past what is only proposed for this one
    const boxes = formula && !asText && palette !== undefined && value.includes('=');

    if (event.key === 'Tab' && boxes && from !== null && chosen === undefined) {
      const empty = shown.start === shown.end;
      const next = event.shiftKey || empty ? besideHole(value, from, event.shiftKey) : undefined;

      if (next !== undefined) {
        event.preventDefault();
        moveTo(next);
        return;
      }
    }

    const row = rows[at];

    if (
      row &&
      ((event.key === 'Tab' && !event.shiftKey) || (event.key === 'Enter' && chosen !== undefined))
    ) {
      event.preventDefault();
      take(row);
      return;
    }

    // To the next box after a word too, then out of the brackets
    if (event.key === 'Tab' && !event.shiftKey && boxes && from !== null) {
      const next = besideHole(value, from, false) ?? outOf(value, from);

      if (next !== undefined) {
        event.preventDefault();
        moveTo(next);
        return;
      }
    }

    if (event.key === 'Escape' && listed) {
      event.preventDefault();
      setClosed(true);
      setChosen(undefined);
      return;
    }

    // A formula goes on under itself
    if (event.key === 'Enter' && event.shiftKey && formula && value.includes('=')) {
      event.preventDefault();
      put(from ?? value.length, to ?? value.length, '\n');
      return;
    }

    if (event.key === 'Enter' || event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onKey(event.key, event.shiftKey);
    }
  };

  // An empty box is something to fill, not a fault
  const fault =
    settled &&
    result?.unfinished !== true &&
    (result?.spots === undefined || holesOf(value, result.spots).length === 0)
      ? result?.at
      : undefined;
  const inked = pieces ?? (fault ? [{ text: value }] : undefined);
  const place = useMemo(
    () => (inDrawing ? caretPlace(value, spots, caret) : undefined),
    [caret, inDrawing, spots, value],
  );
  const [faultFrom, faultTo] = fault ?? [];
  const typing = useMemo<TypedIn | undefined>(() => {
    if (!inDrawing) {
      return undefined;
    }

    const colours: { start: number; end: number; colour: string }[] = [];
    let start = 0;

    for (const { text, colour } of pieces ?? []) {
      if (colour !== undefined) {
        colours.push({ start, end: start + text.length, colour });
      }

      start += text.length;
    }

    return {
      place: focused ? place : undefined,
      selected: [caret, Math.max(caret, selectedTo)],
      fault: faultFrom === undefined || faultTo === undefined ? undefined : [faultFrom, faultTo],
      colours,
    };
  }, [caret, faultFrom, faultTo, focused, inDrawing, pieces, place, selectedTo]);

  return (
    <span
      className={`vp-field ${className ?? ''}`}
      data-inside={inDrawing ? '' : undefined}
      data-focused={focused ? '' : undefined}
    >
      {set !== undefined && value.includes('=') && (
        <SetView
          set={set}
          typed={asSeen(value)}
          size={SET_PX}
          spots={drawn?.spots}
          caret={caret}
          typing={typing}
          onPress={(to, on) => {
            const field = input.current;
            const at = Math.min(to, value.length);
            const { selectionStart, selectionEnd, selectionDirection } = field ?? {};
            const fixed = selectionDirection === 'backward' ? selectionEnd : selectionStart;
            field?.focus({ preventScroll: true });
            moveTo(at, on ? (fixed ?? at) : at);
            points.current = false;
            setClosed(true);
          }}
        />
      )}
      <span className="vp-line">
        {inked && (
          <span className="vp-inked" ref={under} aria-hidden="true">
            {inkedWith(inked, fault)}
          </span>
        )}
        <input
          ref={input}
          type="text"
          value={oneLine(value)}
          aria-label={label}
          placeholder={placeholder}
          spellCheck={false}
          autoComplete="off"
          {...(formula
            ? {
                role: 'combobox',
                'aria-expanded': rows.length > 0,
                'aria-controls': list,
                'aria-autocomplete': 'list' as const,
                'aria-activedescendant': rows[at] ? `${list}-${String(at)}` : undefined,
              }
            : { role: 'textbox' })}
          aria-invalid={fault ? true : undefined}
          aria-description={boxWords(value, place)}
          data-testid={testId}
          autoFocus={autoFocus}
          onFocus={(event) => {
            setFocused(true);

            // Once: back from another window, what was typed goes on where it was
            if (autoFocus && !opened.current) {
              const { length } = event.currentTarget.value;
              event.currentTarget.setSelectionRange(selectOnFocus === false ? length : 0, length);
            }

            opened.current = true;
          }}
          onPointerDown={() => {
            points.current = false;
          }}
          onChange={(event) => {
            const typed = tidied(event.target.value.replaceAll(BREAK, '\n'));
            points.current = true;
            onChange(typed);
            const at = event.target.selectionStart ?? event.target.value.length;
            setCaret(at);
            setSelectedTo(at);
            setChosen(undefined);
            setClosed(written.current);
            written.current = false;
          }}
          onSelect={(event) => {
            const field = event.currentTarget;
            const start = field.selectionStart ?? 0;
            const end = field.selectionEnd ?? start;
            const [from, to] = wholeRange(field.value, start, end);

            if (from !== start || to !== end) {
              field.setSelectionRange(from, to, field.selectionDirection ?? 'none');
            }

            setCaret(from);
            setSelectedTo(to);
          }}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const pasted = event.clipboardData.getData('text/plain');

            // A formula of several lines; into a field that holds none yet they are lines of their own
            if (pasted.trim().includes('\n') && formula && value.includes('=')) {
              event.preventDefault();
              event.stopPropagation();
              const { selectionStart, selectionEnd } = event.currentTarget;
              put(
                selectionStart ?? value.length,
                selectionEnd ?? value.length,
                pasted.trim().replace(/\r\n?/gu, '\n'),
              );
            }
          }}
          onCopy={(event) => {
            const { value: shown, selectionStart, selectionEnd } = event.currentTarget;
            const copied = shown.slice(selectionStart ?? 0, selectionEnd ?? 0);

            // As it was typed, for another app
            if (copied.includes(BREAK)) {
              event.preventDefault();
              event.clipboardData.setData('text/plain', copied.replaceAll(BREAK, '\n'));
            }
          }}
          onScroll={(event) => {
            if (under.current) {
              under.current.scrollLeft = event.currentTarget.scrollLeft;
            }
          }}
          onBlur={(event) => {
            setFocused(false);

            if (document.hasFocus()) {
              onLeave?.(event.relatedTarget);
            }
          }}
        />
      </span>
      {set !== undefined && formula && value.includes('=') && focused && (
        <button
          type="button"
          className="vp-as-text"
          tabIndex={-1}
          title={asText ? 'Type in the drawing (Ctrl+Shift+E)' : 'Show as text (Ctrl+Shift+E)'}
          aria-pressed={asText}
          onPointerDown={(event) => {
            // The keyboard stays in the field
            event.preventDefault();
          }}
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          onClick={() => {
            showAsText(!asText);
          }}
        >
          Text
        </button>
      )}
      {palette && formula && focused && value.includes('=') && (
        <Palette side={palette} onTake={takeShape} />
      )}
      {(rows.length > 0 || inside) && (
        <FieldList
          id={list}
          field={input}
          from={rows.length > 0 ? shown.start : caret}
          rows={rows}
          at={at}
          inside={inside}
          onTake={take}
        />
      )}
    </span>
  );
}

// What is typed as it is drawn, the part that cannot be read underlined; past the end, a space is
function inkedWith(
  pieces: readonly Piece[],
  fault: readonly [number, number] | undefined,
): ReactNode[] {
  const drawn: ReactNode[] = [];
  let from = 0;
  const add = (text: string, colour: string | undefined, wrong: boolean): void => {
    if (text !== '') {
      drawn.push(
        <span
          key={drawn.length}
          className={wrong ? 'vp-fault' : undefined}
          style={colour === undefined ? undefined : { color: colour }}
        >
          {oneLine(asSeen(text))}
        </span>,
      );
    }
  };
  const [start, end] = fault ?? [Infinity, Infinity];

  for (const { text, colour } of pieces) {
    const a = Math.min(Math.max(start - from, 0), text.length);
    const b = Math.min(Math.max(end - from, a), text.length);
    add(text.slice(0, a), colour, false);
    add(text.slice(a, b), colour, true);
    add(text.slice(b), colour, false);
    from += text.length;
  }

  if (fault && start >= from) {
    add('\u00a0\u00a0', undefined, true);
  }

  return drawn;
}

// The space kept around the list, and the least it takes under the field before it goes above
const GAP_PX = 4;
const EDGE_PX = 8;

let ruler: CanvasRenderingContext2D | null | undefined;

// How far from the field's left edge its letter `at` is
function letterAt(field: HTMLInputElement, at: number): number {
  const style = getComputedStyle(field);
  ruler ??= document.createElement('canvas').getContext('2d');

  if (!ruler) {
    return 0;
  }

  ruler.font = style.font;
  return (
    parseFloat(style.paddingLeft) +
    ruler.measureText(asSeen(field.value.slice(0, at))).width -
    field.scrollLeft
  );
}

// The rows and the function's values, over everything, placed from the caret at each frame as the board or
// the page moves under them
function FieldList({
  id,
  field,
  from,
  rows,
  at,
  inside,
  onTake,
}: {
  id: string;
  field: RefObject<HTMLInputElement | null>;
  from: number;
  rows: readonly Row[];
  at: number;
  inside: Inside | undefined;
  onTake: (row: Row) => void;
}): ReactElement {
  const box = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = box.current;

    // Absent from the tests' document
    if (element && 'showPopover' in element) {
      element.showPopover();
    }
  }, []);

  useLayoutEffect(() => {
    let frame = 0;
    const place = (): void => {
      const element = box.current;
      const input = field.current;

      if (element && input) {
        const line = input.getBoundingClientRect();
        // A block's list goes under its card, whose result stays in sight
        const card = (input.closest('[data-list-under]') ?? input).getBoundingClientRect();
        const { offsetWidth: width, offsetHeight: height } = element;
        // Typed in the drawing, the list is under its caret
        const drawn = input.closest('[data-inside]')?.querySelector('.set-caret');
        const left =
          (drawn
            ? drawn.getBoundingClientRect().left
            : line.left + Math.min(letterAt(input, from), line.width)) - EDGE_PX;
        // Under the palette when it is there too
        const shapes = input
          .closest('.vp-field')
          ?.querySelector('.vp-palette[data-side="below"]')
          ?.getBoundingClientRect();
        const below = Math.max(card.bottom, shapes?.bottom ?? 0) + GAP_PX;
        const above = card.top - GAP_PX - height;
        const fits = below + height <= window.innerHeight - EDGE_PX || above < EDGE_PX;
        const top = fits ? Math.min(below, window.innerHeight - EDGE_PX - height) : above;
        element.style.transform = `translate(${String(
          Math.round(Math.max(EDGE_PX, Math.min(left, window.innerWidth - width - EDGE_PX))),
        )}px, ${String(Math.round(top))}px)`;
      }

      frame = requestAnimationFrame(place);
    };

    place();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [field, from]);

  useEffect(() => {
    box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  return (
    <div
      ref={box}
      className="vp-proposals"
      popover="manual"
      onPointerDown={(event) => {
        // The keyboard stays in the field
        event.preventDefault();
      }}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onDoubleClick={(event) => {
        event.stopPropagation();
      }}
    >
      {inside && <Signature inside={inside} />}
      {rows.length > 0 && (
        <ul id={id} role="listbox" aria-label="Names and functions">
          {rows.map((row, rank) => (
            <li
              key={`${row.isFunction ? 'f' : row.sample ? 's' : 'n'}${row.put ?? row.name}`}
              id={`${id}-${String(rank)}`}
              role="option"
              aria-selected={rank === at}
              onPointerDown={(event) => {
                event.preventDefault();
                onTake(row);
              }}
            >
              <span className={row.isFunction || row.sample ? 'vp-function' : 'vp-choice'}>
                {row.name}
                {row.isFunction && '('}
              </span>
              <span className="vp-about">{row.page ?? row.note}</span>
              {row.sample !== undefined && <SignDrawing sample={row.sample} />}
              {row.worth !== undefined && <span className="vp-worth">{row.worth}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// round(value; digits), the value being typed in bold
function Signature({ inside: { of, value } }: { inside: Inside }): ReactElement {
  const now = of.more ? Math.min(value, of.values.length - 1) : value;

  return (
    <div className="vp-signature" data-testid="signature">
      {of.name}(
      {of.values.map((name, at) => (
        <span key={at}>
          {at > 0 && '; '}
          {at === now ? <b>{name}</b> : name}
        </span>
      ))}
      {of.more && '; …'})
    </div>
  );
}
