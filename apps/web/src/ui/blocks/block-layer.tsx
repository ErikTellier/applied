// What the blocks that calculate draw over the board (docs/specs/formulas.md, step 3): the editor of the
// one being typed, on its block, with its name, its formula, what it gives now and the names proposed;
// the outlines of the blocks it reads, each in the colour of its name; and the red outline, with a mark
// that says why, of an object watched by a test that is false. All are HTML over the canvas, placed again
// at each frame while there is any; with none, no frame is asked for.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactElement,
} from 'react';
import type { LineResult } from '../../api/lines.js';
import type { NotebookPage } from '../../api/notebook.js';
import type { Variable } from '../../api/variables.js';
import { NEW_LINE, type BlockDraft } from '../../board/blocks.js';
import type { BoardEngine } from '../../board/board-engine.js';
import { boardToScreen } from '../../board/camera.js';
import { inked, nameColour, namesOn } from '../../board/formula-names.js';
import { keyOf } from '../../board/live-layer.js';
import { boardVariables } from '../../board/variables.js';
import { FormulaField } from '../variables-page/formula-field.js';
import './blocks.css';

/** What the layer uses of the engine (the engine itself fits). */
export type BlockEngine = Pick<BoardEngine, 'blocks' | 'editor' | 'view' | 'viewport' | 'play'>;

/**
 * BlockLayerProps
 *
 * Usage:  engine: the board's; hidden: whether the interface is hidden; page: the page shown's id; pages:
 * the project's, whose names a formula may write ("Arm.L").
 */
export interface BlockLayerProps {
  engine: BlockEngine;
  hidden: boolean;
  page: number;
  pages: readonly NotebookPage[];
}

// The outlines drawn at most: a board of failing tests says it on enough of them
const MAX_OUTLINES = 300;
// The editor's least width, and the space kept between it and the board's edges, in CSS pixels
const EDITOR_PX = 260;
const EDGE_PX = 8;

// An outline around a brick: its colour, and why when a test is false
interface Outline {
  brick: number;
  colour?: string;
  why?: string;
}

const subscribeLines = (listener: () => void): (() => void) => boardVariables.subscribe(listener);

/**
 * BlockLayer
 *
 * Args:    props: BlockLayerProps
 * Returns: the editor open, the outlines and the marks; nothing in Play nor with the interface hidden
 */
export function BlockLayer({ engine, hidden, page, pages }: BlockLayerProps): ReactElement | null {
  const { blocks } = engine;
  const draft = useSyncExternalStore(blocks.subscribe, blocks.get);
  const lines = useSyncExternalStore(subscribeLines, () => boardVariables.all());
  const { playing } = useSyncExternalStore(engine.play.subscribe, engine.play.get);
  const off = hidden || playing;
  const names = useMemo(
    () =>
      draft
        ? namesOn(
            page,
            lines.filter((line) => line.id !== draft.line?.id),
            pages,
          )
        : new Map<string, Variable>(),
    [draft, lines, page, pages],
  );

  const outlines = useMemo<Outline[]>(() => {
    const failing = lines.flatMap((line) =>
      line.watches !== undefined && line.result !== undefined && line.result.test !== true
        ? line.watches.map((brick) => ({
            brick,
            why: `${line.line ?? line.name}: ${line.result?.error ?? 'False'}`,
          }))
        : [],
    );
    const read = draft
      ? inked(draft.input, names).flatMap(({ line, rank }) =>
          (line?.blocks ?? []).map(({ brick }) => ({ brick, colour: nameColour(rank ?? 0) })),
        )
      : [];

    return [...read, ...failing].slice(0, MAX_OUTLINES);
  }, [draft, lines, names]);

  const layer = useRef<HTMLDivElement>(null);
  const busy = !off && (draft !== undefined || outlines.length > 0);

  useEffect(() => {
    if (!busy) {
      return undefined;
    }

    let frame = 0;
    const place = (): void => {
      for (const element of layer.current?.children ?? []) {
        if (!(element instanceof HTMLElement)) {
          continue;
        }

        const key = engine.editor.keyNow(element.dataset['brick'] ?? '');
        const fields = engine.editor.fieldsOf(key);

        if (!fields || fields.hidden === true) {
          element.style.display = 'none';
          continue;
        }

        const { scale } = engine.view;
        const { width, height } = engine.viewport;
        const corner = boardToScreen(engine.view, engine.viewport, fields);
        const across = fields.width * scale;
        const down = fields.height * scale;
        element.style.display = '';

        if (element.dataset['editor'] !== undefined) {
          const wide = Math.max(across, EDITOR_PX);
          const left = Math.max(EDGE_PX, Math.min(corner.x, width - wide - EDGE_PX));
          const top = Math.max(
            EDGE_PX,
            Math.min(corner.y, height - element.offsetHeight - EDGE_PX),
          );
          element.style.width = `${String(wide)}px`;
          element.style.minHeight = `${String(down)}px`;
          element.style.transform = `translate(${String(left)}px, ${String(top)}px)`;
        } else {
          const turned = fields.angle ? ` rotate(${String(fields.angle)}turn)` : '';
          element.style.width = `${String(across)}px`;
          element.style.height = `${String(down)}px`;
          element.style.transform = `translate(${String(corner.x)}px, ${String(corner.y)}px)${turned}`;
        }
      }

      frame = requestAnimationFrame(place);
    };

    place();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [busy, engine]);

  if (!busy) {
    return null;
  }

  return (
    <div ref={layer} className="block-layer" data-testid="block-layer">
      {outlines.map(({ brick, colour, why }, at) => (
        <div
          key={`${String(at)}-${String(brick)}`}
          className="block-outline"
          data-brick={keyOf(brick)}
          data-why={why}
          style={colour === undefined ? undefined : { outlineColor: colour }}
        >
          {why !== undefined && (
            <span className="block-mark" role="img" aria-label={why} title={why}>
              !
            </span>
          )}
        </div>
      ))}
      {draft && (
        <div key={draft.key} className="block-editor" data-brick={draft.key} data-editor="">
          <BlockEditor engine={engine} draft={draft} names={names} page={page} />
        </div>
      )}
    </div>
  );
}

// A line's result in a few words, as a proposal and the editor show it
const worth = (result: LineResult | undefined): string | undefined => result?.error ?? result?.text;

// The name, the formula and what it gives, over the block being typed
function BlockEditor({
  engine,
  draft,
  names,
  page,
}: {
  engine: BlockEngine;
  draft: BlockDraft;
  names: ReadonlyMap<string, Variable>;
  page: number;
}): ReactElement {
  const { blocks } = engine;
  const card = useRef<HTMLDivElement>(null);
  const insertRef = useRef<((name: string) => void) | undefined>(undefined);
  const [result, setResult] = useState<LineResult | undefined>(draft.line?.result);
  const id = draft.line?.id ?? NEW_LINE;
  const { input } = draft;
  // Nothing typed yet but "="
  const bare = ['', '='].includes(input.trim());

  // What it gives as it is typed: the server calculates, nothing is written
  useEffect(() => {
    if (bare) {
      return;
    }

    blocks.attempt([{ id, input, ...(id === NEW_LINE ? { home: page } : {}) }], false, (tried) => {
      setResult(tried.results.get(id));
    });
  }, [bare, blocks, id, input, page]);

  // A press on another block writes its name; one elsewhere keeps what is typed and goes on
  useEffect(() => {
    const onPress = (event: PointerEvent): void => {
      const target = event.target as Node;

      if (event.button !== 0 || card.current?.contains(target)) {
        return;
      }

      const key =
        target instanceof HTMLCanvasElement ? blocks.at(event.clientX, event.clientY) : undefined;
      const other = key === undefined ? undefined : blocks.of(key)?.line;
      const name = other && [...names].find(([, line]) => line.id === other.id)?.[0];

      if (key === blocks.draft?.key || name !== undefined) {
        event.preventDefault();
        event.stopPropagation();

        if (name !== undefined) {
          insertRef.current?.(name);
        }

        return;
      }

      blocks.finish();
    };
    // The keyboard stays in the field when a press wrote a name
    const onMouse = (event: MouseEvent): void => {
      if (event.target instanceof HTMLCanvasElement && blocks.draft) {
        event.preventDefault();
      }
    };

    window.addEventListener('pointerdown', onPress, { capture: true });
    window.addEventListener('mousedown', onMouse, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', onPress, { capture: true });
      window.removeEventListener('mousedown', onMouse, { capture: true });
    };
  }, [blocks, names]);

  return (
    <div
      ref={card}
      className="block-card"
      role="group"
      aria-label="Formula"
      onKeyDown={(event) => {
        event.stopPropagation();

        if (event.key === 'Enter' || event.key === 'Escape') {
          event.preventDefault();
          blocks.finish();
        }
      }}
      onBlur={(event) => {
        // Left by the keyboard for another part of the page
        if (event.relatedTarget && !card.current?.contains(event.relatedTarget)) {
          blocks.finish();
        }
      }}
    >
      <input
        className="block-name"
        aria-label="Name"
        value={draft.name}
        spellCheck={false}
        onFocus={(event) => {
          event.currentTarget.select();
        }}
        onChange={(event) => {
          blocks.type({ name: event.target.value });
        }}
      />
      <FormulaField
        value={input}
        names={[...names.keys()]}
        worthOf={(word) => worth(names.get(word)?.result)}
        label="Value or formula"
        autoFocus
        selectOnFocus={draft.line !== undefined && draft.line.formula === undefined}
        className="block-formula"
        insertRef={insertRef}
        inked={inked(input, names).map(({ text, rank }, at) => (
          <span key={at} style={rank === undefined ? undefined : { color: nameColour(rank) }}>
            {text}
          </span>
        ))}
        onChange={(value) => {
          blocks.type({ input: value });
        }}
        onKey={(key, back) => {
          if (key === 'Tab') {
            if (back) {
              card.current?.querySelector<HTMLInputElement>('.block-name')?.focus();
            }

            return;
          }

          blocks.finish();
        }}
      />
      <output
        className="block-result"
        data-error={bare || result?.error === undefined ? undefined : ''}
        data-test={result?.test === undefined ? undefined : String(result.test)}
      >
        {(bare ? undefined : worth(result)) ?? '\u00a0'}
      </output>
    </div>
  );
}
