// The field where a value or a formula is typed, the same everywhere (docs/specs/formulas-for-people.md,
// items 1 to 8): in a block, in a page's cell, in the field that adds a line, in an inspector. The names and
// functions that fit the word typed are proposed under it, in the window's top layer so that nothing cuts
// them: Tab or a press takes one, Enter only once the arrows chose it. Inside a function its values are
// said. An error waits for a pause: its part of the formula is then underlined, and the name a wrong one
// looks like is proposed. Enter, Escape and Tab are told to the page, which keeps or gives up what was typed.
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import type { LineResult } from '../../api/lines.js';
import {
  applyProposal,
  callAt,
  proposals,
  used,
  type Choice,
  type Inside,
  type Proposal,
  type Row,
} from './proposals.js';

/** A piece of what is typed as it is drawn: its text, and its colour when it is a name read. */
export interface Piece {
  text: string;
  colour?: string | undefined;
}

/**
 * FormulaFieldProps
 *
 * Usage:  value: what is typed; choices: the names that may be read, left out for a text that is no
 * formula; onChange: each key; onKey: Enter, Escape or Tab (with Shift) when the list does not take it;
 * onLeave: the keyboard gone elsewhere in the page, not to another window; label: what a reader names it;
 * placeholder: what it says empty; autoFocus: focused when shown, its text selected unless selectOnFocus is
 * false; pieces: what is typed with its names in colour; result: what it gives now, whose fault is
 * underlined; onSettled: told when a fault may be said, 1 s after the last key with the list closed, and
 * when it may not any more; insertRef: given what puts a name where the caret is.
 */
export interface FormulaFieldProps {
  value: string;
  choices?: readonly Choice[] | undefined;
  onChange: (value: string) => void;
  onKey: (key: 'Enter' | 'Escape' | 'Tab', back: boolean) => void;
  onLeave?: () => void;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  selectOnFocus?: boolean;
  className?: string;
  testId?: string;
  pieces?: readonly Piece[];
  result?: LineResult | undefined;
  onSettled?: (settled: boolean) => void;
  insertRef?: RefObject<((name: string) => void) | undefined>;
}

// How long after the last key a fault is said
const SETTLE_MS = 1000;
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
  result,
  onSettled,
  insertRef,
}: FormulaFieldProps): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const under = useRef<HTMLSpanElement>(null);
  const [caret, setCaret] = useState(value.length);
  // The row the arrows chose; none until they do
  const [chosen, setChosen] = useState<number | undefined>(undefined);
  const [closed, setClosed] = useState(false);
  const [focused, setFocused] = useState(false);
  const [settledOn, setSettledOn] = useState<string | undefined>(value);
  // A name a press wrote is not one to look for
  const written = useRef(false);
  const opened = useRef(false);
  const list = useId();
  const formula = choices !== undefined;
  const asked = focused && !closed && formula;
  const proposal = asked ? proposals(value, caret, choices) : NOTHING;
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

    if (!execCommand?.call(document, 'insertText', false, text)) {
      onChange(value.slice(0, start) + text + value.slice(end));
    }

    setCaret(after);
    setChosen(undefined);
    requestAnimationFrame(() => {
      field.setSelectionRange(after, after);
    });
  };

  const take = (row: Row): void => {
    const next = applyProposal(value, shown, row);
    const taken = next.text.slice(shown.start, next.text.length - (value.length - shown.end));
    used(row.name);
    put(shown.start, shown.end, taken, next.caret);
  };

  useEffect(() => {
    if (insertRef) {
      insertRef.current = (name) => {
        const start = input.current?.selectionStart ?? value.length;
        written.current = true;
        put(start, input.current?.selectionEnd ?? start, name);
        setClosed(true);
      };
    }
  });

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // The page's keys are not the field's
    event.stopPropagation();

    if (event.nativeEvent.isComposing) {
      return;
    }

    if (rows.length > 0 && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // The first press of ↓ chooses the row that stands out already
      const next = chosen === undefined ? (step > 0 ? 0 : rows.length - 1) : chosen + step;
      setChosen((next + rows.length) % rows.length);
      return;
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

    if (event.key === 'Escape' && listed) {
      event.preventDefault();
      setClosed(true);
      setChosen(undefined);
      return;
    }

    if (event.key === 'Enter' || event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onKey(event.key, event.shiftKey);
    }
  };

  const fault = settled && result?.unfinished !== true ? result?.at : undefined;
  const drawn = pieces ?? (fault ? [{ text: value }] : undefined);

  return (
    <span className={`vp-field ${className ?? ''}`}>
      {drawn && (
        <span className="vp-inked" ref={under} aria-hidden="true">
          {inkedWith(drawn, fault)}
        </span>
      )}
      <input
        ref={input}
        type="text"
        value={value}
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
        onChange={(event) => {
          onChange(event.target.value);
          setCaret(event.target.selectionStart ?? event.target.value.length);
          setChosen(undefined);
          setClosed(written.current);
          written.current = false;
        }}
        onSelect={(event) => {
          setCaret(event.currentTarget.selectionStart ?? 0);
        }}
        onKeyDown={onKeyDown}
        onScroll={(event) => {
          if (under.current) {
            under.current.scrollLeft = event.currentTarget.scrollLeft;
          }
        }}
        onBlur={() => {
          setFocused(false);

          if (document.hasFocus()) {
            onLeave?.();
          }
        }}
      />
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
          {text}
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
    ruler.measureText(field.value.slice(0, at)).width -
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
        const left = line.left + Math.min(letterAt(input, from), line.width) - EDGE_PX;
        const below = card.bottom + GAP_PX;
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
              key={`${row.isFunction ? 'f' : 'n'}${row.name}`}
              id={`${id}-${String(rank)}`}
              role="option"
              aria-selected={rank === at}
              onPointerDown={(event) => {
                event.preventDefault();
                onTake(row);
              }}
            >
              <span className={row.isFunction ? 'vp-function' : 'vp-choice'}>
                {row.name}
                {row.isFunction && '('}
              </span>
              <span className="vp-about">{row.page ?? row.note}</span>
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
