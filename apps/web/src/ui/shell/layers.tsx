// The page's layers (docs/specs/layers-and-modes.md, items 20 to 31): under the pages, in Advanced, the
// objects of the page shown, the front first, frames and groups unfolding. Only the rows in view are
// drawn and only the blocks of rows looked at are read, so a page of a million objects lists as a small
// one. The lists are layers-rows.ts', what a row does on the board layers-actions.ts', a row's drawing
// layers-row.tsx'. Loaded on first use, outside the first script.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { SHAPE_FRAME } from '@applied/contracts/brick';
import {
  fetchArrowCounts,
  fetchLayerPath,
  fetchLayers,
  type LayerRow,
  type LayerStep,
} from '../../api/layers.js';
import { isArrowKey } from '../../board/arrows.js';
import type { BoardEngine } from '../../board/board-engine.js';
import { LayerActions, type DropTarget, type RowAt } from './layers-actions.js';
import { ArrowsRow, LayerRowView, WaitingRow, indent } from './layers-row.js';
import {
  LAYERS_BLOCK,
  Layers as Lists,
  childList,
  isArrowList,
  rowName,
  type Line,
} from './layers-rows.js';
import './layers.css';

// A row's height, in pixels, and the rows drawn past each edge of the view
const ROW_PX = 28;
const SPARE_ROWS = 12;
// How long after a change of the board the lists are read again: several changes, one reading
const REFRESH_MS = 200;
// The blocks read at once for the lines in view: scrolled fast, those passed over are never asked
const MAX_READING = 4;
// The panel's height: where it is kept, what it opens at, what it leaves the pages and itself
const HEIGHT_KEY = 'applied.layersHeight';
const DEFAULT_HEIGHT = 320;
const LEAST_HEIGHT = 120;
const LEAST_PAGES = 160;
const HEIGHT_STEP = 16;
// What a drag of rows carries: nothing another app reads
const DRAG_TYPE = 'application/x-applied-layers';

// The height kept, in the browser
function keptHeight(): number {
  const kept = Number(localStorage.getItem(HEIGHT_KEY));
  return Number.isFinite(kept) && kept >= LEAST_HEIGHT ? kept : DEFAULT_HEIGHT;
}

// Where a drop would go: the target, and the line drawn for it (over the line `at`, `depth` in), or
// the frame's row lit
interface Drop {
  target: DropTarget;
  at: number;
  depth: number;
  into: boolean;
}

/**
 * LayersProps
 *
 * Usage:  the board's engine, the id of the page shown, and `saves`, the last change of the board
 *         known: the lists are read again when it grows.
 */
export interface LayersProps {
  engine: BoardEngine;
  page: number;
  saves: number;
}

/**
 * LayersPanel
 *
 * Args:    see LayersProps
 * Returns: the "Layers" section, its top edge dragged to size it; a page shown has its own lists, all
 *          folded
 */
export function LayersPanel({ engine, page, saves }: LayersProps): ReactElement {
  const section = useRef<HTMLElement>(null);
  const [height, setHeight] = useState(keptHeight);

  // As asked, within what the column leaves
  const resize = (asked: number): void => {
    const column = section.current?.parentElement?.clientHeight ?? Infinity;
    const next = Math.round(Math.max(LEAST_HEIGHT, Math.min(asked, column - LEAST_PAGES)));
    setHeight(next);

    try {
      localStorage.setItem(HEIGHT_KEY, String(next));
    } catch {
      // A browser that keeps nothing still resizes, for this session
    }
  };

  const onEdgeDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button !== 0) {
      return;
    }

    event.preventDefault();
    const edge = event.currentTarget;
    const from = event.clientY;
    const started = section.current?.offsetHeight ?? height;
    const onMove = (move: globalThis.PointerEvent): void => {
      resize(started + from - move.clientY);
    };
    const onUp = (): void => {
      edge.removeEventListener('pointermove', onMove);
      edge.removeEventListener('pointerup', onUp);
      edge.removeEventListener('pointercancel', onUp);
    };
    edge.setPointerCapture(event.pointerId);
    edge.addEventListener('pointermove', onMove);
    edge.addEventListener('pointerup', onUp);
    edge.addEventListener('pointercancel', onUp);
  };

  return (
    <section ref={section} className="layers" aria-label="Layers" style={{ flexBasis: height }}>
      <div
        role="separator"
        aria-orientation="horizontal"
        aria-label="Layers' height"
        aria-valuenow={height}
        aria-valuemin={LEAST_HEIGHT}
        tabIndex={0}
        className="layers-edge"
        onPointerDown={onEdgeDown}
        onDoubleClick={() => {
          resize(DEFAULT_HEIGHT);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
            event.preventDefault();
            resize(height + (event.key === 'ArrowUp' ? HEIGHT_STEP : -HEIGHT_STEP));
          }
        }}
      />
      <div className="page-tree-title">
        <h2 className="page-tree-title-name">Layers</h2>
      </div>
      <LayerList key={page} engine={engine} page={page} saves={saves} />
    </section>
  );
}

// The selection as the list last saw it, to tell a change of it from a hover
const selectionOf = (engine: BoardEngine): string => [...engine.selection.selected].join(' ');

// The rows of a page, those in view drawn
function LayerList({ engine, page, saves }: LayersProps): ReactElement {
  const actions = useMemo(() => new LayerActions(engine), [engine]);
  // The lists are read into and unfolded in place: `redraw` after each change
  const [lists] = useState(() => new Lists());
  const [, setTurn] = useState(0);
  const redraw = useCallback(() => {
    setTurn((turn) => turn + 1);
  }, []);
  const scroller = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ first: 0, rows: 0 });
  // The line the keyboard is on, the one a Shift range starts from, the object being renamed
  const [cursor, setCursor] = useState(0);
  const anchor = useRef(0);
  const [renaming, setRenaming] = useState<string>();
  const [drop, setDrop] = useState<Drop>();
  const dragged = useRef<RowAt[]>([]);
  // The blocks on their way, and the reading they are of: an older one's answer is left
  const asked = useRef(new Set<string>());
  const reading = useRef(0);
  // How many are on their way, and whether the lines in view wait for one to come
  const flying = useRef(0);
  const waiting = useRef(false);
  const alive = useRef(true);
  const opened = useRef(false);
  const seen = useRef({ selection: '', edits: -1 });

  useEffect(() => {
    alive.current = true;

    return () => {
      alive.current = false;
      engine.selection.hoverRow(undefined);
    };
  }, [engine]);

  // A block read, the lists open whose row it no longer has found again or folded
  const load = useCallback(
    async (list: string, from: number): Promise<void> => {
      const turn = reading.current;
      const key = `${String(turn)} ${list} ${String(from)}`;

      if (asked.current.has(key)) {
        return;
      }

      asked.current.add(key);
      const arrows = isArrowList(list);
      flying.current += 1;
      const block = await fetchLayers(page, arrows ? list.slice(0, -1) : list, arrows, from);
      flying.current -= 1;

      if (waiting.current && alive.current) {
        waiting.current = false;
        redraw();
      }

      // One refused is asked again at the next change of the board, not at each drawing
      if (!block || !alive.current || turn !== reading.current) {
        return;
      }

      asked.current.delete(key);

      for (const child of lists.take(list, block)) {
        const path = /^\d+$/u.test(child)
          ? await fetchLayerPath(page, 'brick', Number(child))
          : undefined;
        const last = path?.at(-1);

        if (last && (last.in === '' || lists.isOpen(last.in))) {
          lists.unfold(child, last.in, last.index);
        } else {
          lists.fold(child);
        }
      }

      redraw();
    },
    [lists, page, redraw],
  );

  // Read again once the board changed: a moment after, so that a run of changes is one reading
  const timer = useRef<number>(undefined);
  useEffect(() => {
    timer.current ??= window.setTimeout(
      () => {
        timer.current = undefined;

        // The first time, the reading the lines in view asked for is on its way
        if (opened.current) {
          reading.current += 1;
          asked.current.clear();
          lists.stale();
        }

        opened.current = true;
        void fetchArrowCounts(page).then((counts) => {
          if (counts && alive.current) {
            lists.countArrows(counts);
            redraw();
          }
        });
        redraw();
      },
      lists.read ? REFRESH_MS : 0,
    );
  }, [saves, lists, page, redraw]);
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      timer.current = undefined;
    },
    [],
  );

  // The lines in view, from the scroll
  const measure = useCallback((): void => {
    const element = scroller.current;

    if (element) {
      const first = Math.floor(element.scrollTop / ROW_PX);
      const rows = Math.ceil(element.clientHeight / ROW_PX) + 1;
      setView((was) => (was.first === first && was.rows === rows ? was : { first, rows }));
    }
  }, []);
  useLayoutEffect(() => {
    const element = scroller.current;

    if (!element) {
      return undefined;
    }

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => {
      observer.disconnect();
    };
  }, [measure]);

  const { count } = lists;
  const first = Math.max(0, Math.min(view.first, count) - SPARE_ROWS);
  const last = Math.min(count, view.first + view.rows + SPARE_ROWS);

  // What the lines in view need, read
  useEffect(() => {
    for (const { list, from } of lists.missing(first, last)) {
      if (flying.current >= MAX_READING) {
        waiting.current = true;
        break;
      }

      void load(list, from);
    }
  });

  const scrollTo = useCallback((line: number): void => {
    const element = scroller.current;

    if (element) {
      const top = line * ROW_PX;

      if (top < element.scrollTop) {
        element.scrollTop = top;
      } else if (top + ROW_PX > element.scrollTop + element.clientHeight) {
        element.scrollTop = top + ROW_PX - element.clientHeight;
      }
    }
  }, []);

  // What is selected on the board shown: what it is in unfolded, its row in view (item 23)
  const reveal = useCallback(async (): Promise<void> => {
    const { selection, editor } = engine;
    const shown = selectionOf(engine);
    const [key] = selection.selected;

    if (key === undefined) {
      return;
    }

    const arrow = isArrowKey(key);
    const id = arrow ? editor.arrows.get(key)?.id : editor.idOf(key);
    const path =
      id === undefined ? undefined : await fetchLayerPath(page, arrow ? 'arrow' : 'brick', id);

    // Not saved yet, or another selected meanwhile
    if (!path || !alive.current || selectionOf(engine) !== shown) {
      return;
    }

    const steps = wholeGroupOf(engine, path);

    // Each list on the way, where the row is in it
    await Promise.all(
      steps
        .filter((step) => !step.arrows && lists.rowAt(step.in, step.index) === undefined)
        .map((step) => load(step.in, Math.floor(step.index / LAYERS_BLOCK) * LAYERS_BLOCK)),
    );

    if (selectionOf(engine) === shown) {
      const line = lists.reveal(steps);
      redraw();

      if (line !== undefined) {
        setCursor(line);
        anchor.current = line;
        // Once the rows are as many as they now are
        requestAnimationFrame(() => {
          scrollTo(line);
        });
      }
    }
  }, [engine, lists, load, page, redraw, scrollTo]);

  // The board's selection and edits followed, not its drags: the rows are drawn again at the drop
  useEffect(() => {
    let frame: number | undefined;
    const look = (): void => {
      frame = undefined;

      if (engine.selection.busy) {
        return;
      }

      const { edits } = engine.editor;
      const selection = selectionOf(engine);
      const was = seen.current;

      if (selection !== was.selection || edits !== was.edits) {
        seen.current = { selection, edits };
        redraw();

        if (selection !== was.selection) {
          void reveal();
        }
      }
    };
    look();
    const stop = engine.onObjects(() => {
      frame ??= requestAnimationFrame(look);
    });

    return () => {
      stop();

      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }
    };
  }, [engine, redraw, reveal]);

  // A selection made here: its row is where it was pressed, nothing to bring in view
  const selected = (): void => {
    seen.current = { selection: selectionOf(engine), edits: engine.editor.edits };
    redraw();
  };

  const rowAt = (at: number): RowAt | undefined => {
    const found = lists.lineAt(at);
    return found?.kind === 'row' && found.row ? { list: found.list, row: found.row } : undefined;
  };

  const fold = (line: Line): void => {
    if (line.kind === 'arrows') {
      lists.toggleArrows(line.list);
    } else {
      const child = line.row && childOf(lists, line.list, line.row);

      if (child !== undefined) {
        if (lists.isOpen(child)) {
          lists.fold(child);
        } else {
          lists.unfold(child, line.list, line.index);
        }
      }
    }

    redraw();
  };

  // A press on a row: it alone, with Shift all from the last pressed, with Ctrl it too or no longer
  const press = async (
    at: number,
    keys: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean },
  ): Promise<void> => {
    const row = rowAt(at);
    setCursor(at);

    if (!row) {
      return;
    }

    if (keys.shiftKey) {
      const [from, to] = [Math.min(anchor.current, at), Math.max(anchor.current, at)];
      const rows: RowAt[] = [];

      for (let line = from; line <= to; line += 1) {
        const one = rowAt(line);

        if (one) {
          rows.push(one);
        }
      }

      await actions.select(rows);
    } else {
      anchor.current = at;

      if (keys.ctrlKey || keys.metaKey) {
        await actions.toggle(row);
      } else {
        await actions.select([row]);
      }
    }

    selected();
  };

  // The rows selected, else the one given: what the eye, the padlock and a drag act on
  const rowsFor = (at: RowAt): RowAt[] => {
    if (!actions.isSelected(at)) {
      return [at];
    }

    const names = new Set(
      [...engine.selection.selected].map((key) => {
        const arrow = isArrowKey(key) ? engine.editor.arrows.get(key) : undefined;
        return arrow ? `a${String(arrow.id)}` : String(engine.editor.idOf(key));
      }),
    );
    return [...lists.held()]
      .filter((one) => ('group' in one.row ? actions.isSelected(one) : names.has(rowName(one.row))))
      .sort((a, b) => (lists.lineOf(a.list, a.index) ?? 0) - (lists.lineOf(b.list, b.index) ?? 0));
  };

  const flag = (at: RowAt, which: 'hidden' | 'locked'): void => {
    void actions.flag(rowsFor(at), which, !actions.shown(at)[which]).then(redraw);
  };

  const startRename = (at: RowAt): void => {
    if (!('group' in at.row)) {
      setRenaming(rowName(at.row));
    }
  };

  // The board's menu for the selection, the row selected first when it was not (item 30)
  const openMenu = async (at: number, here: RowAt, x: number, y: number): Promise<void> => {
    if (!actions.isSelected(here)) {
      await press(at, { shiftKey: false, ctrlKey: false, metaKey: false });
    }

    const rename = (): void => {
      startRename(here);
    };
    engine.openContextMenu(x, y, 'selection', 'group' in here.row ? undefined : rename);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    // A row's field has its own keys
    if (event.target !== event.currentTarget) {
      return;
    }

    const line = lists.lineAt(cursor);
    const here = rowAt(cursor);
    const child =
      line?.kind === 'row' && line.row ? childOf(lists, line.list, line.row) : undefined;
    const open =
      line?.kind === 'arrows' ? line.open : child !== undefined ? lists.isOpen(child) : undefined;
    const go = (to: number): void => {
      const next = Math.max(0, Math.min(to, count - 1));
      setCursor(next);
      scrollTo(next);
    };
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey;

    if (plain && event.key === 'ArrowDown') {
      go(cursor + 1);
    } else if (plain && event.key === 'ArrowUp') {
      go(cursor - 1);
    } else if (plain && event.key === 'Home') {
      go(0);
    } else if (plain && event.key === 'End') {
      go(count - 1);
    } else if (plain && event.key === 'ArrowRight') {
      if (line && open === false) {
        fold(line);
      } else if (open) {
        go(cursor + 1);
      }
    } else if (plain && event.key === 'ArrowLeft') {
      if (line && open) {
        fold(line);
      } else if (line && line.depth > 0) {
        // The row that holds it: the nearest above, less far in
        let above = cursor - 1;

        while (above > 0 && (lists.lineAt(above)?.depth ?? 0) >= line.depth) {
          above -= 1;
        }

        go(above);
      }
    } else if (event.key === 'Enter' && !event.altKey) {
      if (line?.kind === 'arrows') {
        fold(line);
      } else {
        void press(cursor, event);
      }
    } else if (event.key === 'F2') {
      if (here) {
        startRename(here);
      }
    } else if (event.key === 'Escape') {
      engine.focus();
    } else if (event.key === 'Tab' || ['Shift', 'Control', 'Alt', 'Meta'].includes(event.key)) {
      return;
    } else {
      // The board's keys act on the selection from here too: Delete, Ctrl+G, Ctrl+C…
      toBoard(engine, event);
      return;
    }

    event.preventDefault();
    event.stopPropagation();
  };

  // Where a drag over the rows would drop: over or under a row by its half, in a frame by its middle
  const dropOf = (event: DragEvent<HTMLDivElement>): Drop | undefined => {
    const element = event.currentTarget;
    const y = event.clientY - element.getBoundingClientRect().top + element.scrollTop;
    const at = Math.floor(y / ROW_PX);
    const line = lists.lineAt(at);

    if (!line) {
      return { target: { list: '', index: lists.totalOf('') }, at: count, depth: 0, into: false };
    }

    // The arrows come first: under them, what is dropped is the first of their list
    if (line.kind === 'arrows' || isArrowList(line.list)) {
      const list = line.kind === 'arrows' ? line.list : line.list.slice(0, -1);
      const under = lists.lineOf(list, 0);
      const depth = list === '' ? 0 : line.kind === 'arrows' ? line.depth : line.depth - 1;
      return { target: { list, index: 0 }, at: under ?? at + 1, depth, into: false };
    }

    const { row, list, index, depth } = line;

    if (!row) {
      return undefined;
    }

    const part = y / ROW_PX - at;

    if ('id' in row && row.shape === SHAPE_FRAME && part > 0.25 && part < 0.75) {
      return { target: { into: row }, at, depth, into: true };
    }

    if (part < 0.5) {
      return { target: { list, index }, at, depth, into: false };
    }

    const child = childOf(lists, list, row);

    if (child !== undefined && lists.isOpen(child) && lists.totalOf(child) > 0) {
      const under = lists.lineOf(child, 0) ?? at + 1;
      return { target: { list: child, index: 0 }, at: under, depth: depth + 1, into: false };
    }

    return { target: { list, index: index + 1 }, at: at + 1, depth, into: false };
  };

  const drawn = (at: number): ReactElement | undefined => {
    const line = lists.lineAt(at);

    if (!line) {
      return undefined;
    }

    if (line.kind === 'arrows') {
      return (
        <ArrowsRow
          key={`${line.list}!`}
          id={lineId(page, at)}
          depth={line.depth}
          count={line.count}
          open={line.open}
          current={at === cursor}
          onFold={() => {
            setCursor(at);
            fold(line);
          }}
        />
      );
    }

    const { row, list } = line;

    if (!row) {
      return <WaitingRow key={`${list} ${String(line.index)}`} />;
    }

    const here = { list, row };
    const child = childOf(lists, list, row);
    const name = rowName(row);
    const shown = actions.shown(here);

    return (
      <LayerRowView
        key={name}
        id={lineId(page, at)}
        row={row}
        depth={line.depth}
        name={shown.name}
        text={shown.text}
        hidden={shown.hidden}
        locked={shown.locked}
        held={shown.held}
        prefab={shown.prefab}
        fold={child === undefined ? 'none' : lists.isOpen(child) ? 'open' : 'folded'}
        selected={actions.isSelected(here)}
        current={at === cursor}
        into={drop?.into === true && drop.at === at}
        renaming={renaming === name}
        onFold={() => {
          fold(line);
        }}
        onPress={(event) => {
          void press(at, event);
        }}
        onShow={() => {
          void actions.show(here).then(selected);
        }}
        onHover={(over) => {
          actions.hover(over ? here : undefined);
        }}
        onFlag={(which) => {
          flag(here, which);
        }}
        onStartRename={() => {
          startRename(here);
        }}
        onRename={(given) => {
          setRenaming(undefined);
          scroller.current?.focus();

          if (given !== undefined) {
            void actions.rename(here, given).then(redraw);
          }
        }}
        onMenu={(event) => {
          void openMenu(at, here, event.clientX, event.clientY);
        }}
        onDragStart={(event) => {
          event.dataTransfer.setData(DRAG_TYPE, name);
          event.dataTransfer.effectAllowed = 'move';
          dragged.current = rowsFor(here).filter((one) => !('arrow' in one.row));
          actions.hover(undefined);
        }}
      />
    );
  };

  return (
    <div
      ref={scroller}
      role="tree"
      aria-label="Layers of the page"
      aria-multiselectable="true"
      aria-activedescendant={count > 0 ? lineId(page, cursor) : undefined}
      tabIndex={0}
      className="layers-scroll"
      onScroll={measure}
      onKeyDown={onKeyDown}
      onDragOver={(event) => {
        if (dragged.current.length > 0 && event.dataTransfer.types.includes(DRAG_TYPE)) {
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setDrop(dropOf(event));
        }
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setDrop(undefined);
        }
      }}
      onDrop={(event) => {
        const to = dropOf(event);
        const rows = dragged.current;
        event.preventDefault();
        setDrop(undefined);
        dragged.current = [];

        if (to && rows.length > 0) {
          void actions.move(lists, rows, to.target).then(redraw);
        }
      }}
      onDragEnd={() => {
        setDrop(undefined);
        dragged.current = [];
      }}
    >
      {lists.read && count === 0 && <p className="layers-empty">Nothing on this page yet.</p>}
      <div className="layers-space" role="presentation" style={{ height: count * ROW_PX }}>
        <ul className="layers-rows" role="presentation" style={{ top: first * ROW_PX }}>
          {Array.from({ length: Math.max(last - first, 0) }, (_, i) => drawn(first + i))}
        </ul>
        {drop && !drop.into && (
          <div
            className="layers-drop"
            style={{ top: drop.at * ROW_PX - 1, left: indent(drop.depth) }}
          />
        )}
      </div>
    </div>
  );
}

// A line's id in the page, for the keyboard's place to be told
const lineId = (page: number, at: number): string => `layer-${String(page)}-${String(at)}`;

// The list a row unfolds to: a frame that holds arrows alone has one too
const childOf = (lists: Lists, list: string, row: LayerRow): string | undefined =>
  childList(list, row) ??
  ('id' in row && row.shape === SHAPE_FRAME && lists.arrowsOf(String(row.id)) > 0
    ? String(row.id)
    : undefined);

// The steps to what is selected: to a group's row when all of the group is, not to its first member's
function wholeGroupOf(engine: BoardEngine, path: readonly LayerStep[]): LayerStep[] {
  const at = path.findIndex((step) => {
    const group = step.in.split(/[g.]/u).at(-1);
    return (
      step.in.includes('g') &&
      engine.editor.inGroup(Number(group)).every((key) => engine.selection.selected.has(key))
    );
  });
  return at < 0 ? [...path] : path.slice(0, at);
}

// A key typed in the layers given to the board, which takes the keyboard
function toBoard(engine: BoardEngine, event: KeyboardEvent<HTMLElement>): void {
  engine.focus();
  const { key, code, shiftKey, ctrlKey, altKey, metaKey } = event;
  event.stopPropagation();
  event.nativeEvent.stopPropagation();

  const again = new window.KeyboardEvent('keydown', {
    key,
    code,
    shiftKey,
    ctrlKey,
    altKey,
    metaKey,
    bubbles: true,
    cancelable: true,
  });

  if (document.activeElement?.dispatchEvent(again) === false) {
    event.preventDefault();
  }
}
