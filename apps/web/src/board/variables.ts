// The project's variables on the page (docs/specs/variables-and-prefabs.md, step 2): the list the
// description gives, kept for the components, and what the inspector, the pickers and the
// Variables panel do with them and with the colours of a page or a selection.
//
// A colour variable is one of the board's colours: its value changed is its palette's texel
// changed (palette-glsl.ts), shown at the next frame while the picker is dragged and sent once it
// is let go, whatever the number of bricks that follow it. A colour that is no variable changed on
// the whole page is shown the same way, then written on its bricks by the server in one step. In a
// selection it is written on the bricks the selection holds, at each move of the picker: they take
// a colour of their own first, whose texel is changed as the picker moves, then the colour chosen,
// in one step of the history. Each change is one step; its undo sends the values before back.
import { FIRST_BOARD_COLOR, hexOf } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { registerColour } from '../api/client.js';
import {
  fetchLinks,
  recolourPage,
  saveLinks,
  saveVariables,
  type Link,
  type UsedColour,
  type Variable,
  type VariableChange,
  type VariableStyle,
} from '../api/variables.js';
import {
  colourUses,
  keyName,
  recolourArrowEdits,
  recolourEdits,
  type PaintKey,
  type PaintUse,
  type SeenPaints,
  type Painted,
  type PaintedArrow,
} from './colour-usage.js';
import { arrowKeyOf } from './arrows.js';
import type { EditChange } from './board-editor.js';
import type { Undoable } from './history.js';
import { keyOf } from './live-layer.js';
import { boardPaints, COLOR_ROW, FILL_ROW, TEXT_ROW, type BoardPaints } from './palette-glsl.js';

/**
 * VariablesList
 *
 * Usage:  the project's variables as the page knows them, for the components (subscribe,
 *         snapshot) and the palette (their colours' ids and dark values).
 */
export class VariablesList {
  private list: readonly Variable[] = [];
  private readonly listeners = new Set<() => void>();
  // The description's list last taken, and when an answer last gave one
  private seen: readonly Variable[] | undefined;
  private answeredAt = -1;

  /**
   * described
   *
   * Args:    variables: the board's description's; at: when it was asked for
   * Returns: whether they were taken: not the same description read again, nor one asked for before the
   *          last answer, which would show for a moment what a change just replaced
   */
  described(variables: readonly Variable[] | undefined, at: number): boolean {
    if (variables === undefined ? this.seen !== undefined : variables === this.seen) {
      return false;
    }

    if (at < this.answeredAt) {
      return false;
    }

    this.seen = variables;
    this.take(variables ?? []);
    return true;
  }

  /**
   * set
   *
   * Args:    variables: an answer's, newer than any description asked for before
   * Returns: nothing; the components told when they changed, the palette given their colours
   */
  set(variables: readonly Variable[]): void {
    this.answeredAt = performance.now();
    this.take(variables);
  }

  private take(variables: readonly Variable[]): void {
    const same =
      variables === this.list ||
      (variables.length === this.list.length &&
        variables.every((variable, at) => sameVariable(variable, this.list[at])));

    if (same) {
      return;
    }

    this.list = variables;
    boardPaints.setNamed(
      variables.flatMap((variable) =>
        variable.colour === undefined ? [] : [[variable.colour, variable.dark] as const],
      ),
    );

    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * all
   *
   * Returns: the variables, in their order (the same list until one changes)
   */
  all(): readonly Variable[] {
    return this.list;
  }

  /**
   * byId
   *
   * Args:    id: a variable's
   * Returns: it, undefined when there is none
   */
  byId(id: number): Variable | undefined {
    return this.list.find((variable) => variable.id === id);
  }

  /**
   * ofPaint
   *
   * Args:    paint: a brick's paint
   * Returns: the colour variable whose colour it is, undefined for a plain colour
   */
  ofPaint(paint: number): Variable | undefined {
    return paint < FIRST_BOARD_COLOR
      ? undefined
      : this.list.find((variable) => variable.colour === paint);
  }

  /**
   * subscribe
   *
   * Args:    listener: called when the variables change
   * Returns: what stops it
   */
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

const sameVariable = (a: Variable, b: Variable | undefined): boolean =>
  a === b || (b !== undefined && JSON.stringify(a) === JSON.stringify(b));

/** The page's variables: one board is open at a time. */
export const boardVariables = new VariablesList();

/**
 * groupOf
 *
 * Args:    name: a variable's whole name
 * Returns: its group ("Brand" for "Brand/Main", "" for none) and its own name ("Main")
 */
export function groupOf(name: string): { group: string; own: string } {
  const at = name.lastIndexOf('/');
  return at < 0 ? { group: '', own: name } : { group: name.slice(0, at), own: name.slice(at + 1) };
}

/**
 * freeVariableName
 *
 * Args:    wanted: the name asked; taken: the variables there are
 * Returns: it, or it followed by the first number that no variable has
 */
export function freeVariableName(wanted: string, taken: readonly Variable[]): string {
  const names = new Set(taken.map((variable) => variable.name));
  let name = wanted;
  let at = 2;

  while (names.has(name)) {
    name = `${wanted} ${String(at)}`;
    at += 1;
  }

  return name;
}

/**
 * variablePicked
 *
 * Args:    seen: the colour the pipette took, 0xRRGGBBFF, and the colours of the object seen where
 *          it was read, when the point is known; variables: the project's; board: the page shown
 *          and the palette, which gives each variable's value as drawn (its dark one on a Dark page)
 * Returns: the variable to take (docs/specs/variables-and-prefabs.md, item 8), undefined for a plain
 *          colour. The object's first: its variable drawn in that colour, else, when the colour is
 *          none of its own (an edge smoothed, an opacity), its body's, or its text's where the
 *          colour is nearer to it. Then the one whose value it is;
 *          of several with the same value, the page's own before the others, in the list's order,
 *          as the pickers show them.
 */
export function variablePicked(
  seen: { rgba: number; object?: SeenPaints | undefined },
  variables: readonly Variable[],
  board: { page: number | undefined; paints: Pick<BoardPaints, 'rgba'> },
): Variable | undefined {
  const { rgba, object } = seen;
  const ofPaint = ({ paint, row }: PaintKey): Variable | undefined =>
    row === 'own' ? variables.find((variable) => variable.colour === paint) : undefined;
  const valueOf = ({ paint, row }: PaintKey): number =>
    board.paints.rgba(row === 'color' ? COLOR_ROW : FILL_ROW, paint);
  // A line's colour is read darker by a text
  const drawn = (key: PaintKey): boolean =>
    valueOf(key) === rgba ||
    (key.row === 'color' && board.paints.rgba(TEXT_ROW, key.paint) === rgba);
  // How far a colour is from the one seen
  const apart = (other: number): number =>
    Math.hypot(
      (other >>> 24) - (rgba >>> 24),
      ((other >>> 16) & 0xff) - ((rgba >>> 16) & 0xff),
      ((other >>> 8) & 0xff) - ((rgba >>> 8) & 0xff),
    );

  if (object) {
    const exact = object.paints.filter(drawn);
    const { body, text } = object;
    const mixed =
      body && text && apart(board.paints.rgba(TEXT_ROW, text.paint)) < apart(valueOf(body))
        ? text
        : body;
    const linked =
      exact.map(ofPaint).find((variable) => variable !== undefined) ??
      (exact.length === 0 && mixed ? ofPaint(mixed) : undefined);

    if (linked) {
      return linked;
    }
  }

  const same = variables.filter(
    ({ colour }) => colour !== undefined && drawn({ paint: colour, row: 'own' }),
  );
  return same.find(({ page }) => page !== undefined && page === board.page) ?? same[0];
}

/**
 * ColourTarget
 *
 * Usage:  a colour of the Colours section being changed: a variable (everywhere in the project), a
 * colour of the whole page, or a colour of the selection and what it holds.
 */
export type ColourTarget =
  | { kind: 'variable'; variable: Variable }
  | { kind: 'page'; colour: PaintKey; rgba: number }
  | { kind: 'selection'; colour: PaintKey; rgba: number };

/**
 * VariablesHost
 *
 * Usage:  what the actions read and do on the board: the page shown, the selection and what it
 *         holds (carried), a brick's fields and id and an arrow's colour, the history, a selection made, the
 *         inspector read again and a message shown.
 */
export interface VariablesHost {
  page: () => number | undefined;
  selected: () => readonly string[];
  carried: () => readonly string[];
  fieldsOf: (key: string) => BrickFields | undefined;
  arrowColor: (key: string) => number | undefined;
  idOf: (key: string) => number | undefined;
  apply: (changes: EditChange[]) => void;
  begin: () => void;
  end: () => void;
  record: (step: Undoable) => void;
  /** A step done elsewhere joined to the last step on the bricks (History.attach). */
  attach: (step: Undoable) => void;
  /**
   * The variables page `id` the server just made for a variable given no page: what takes it away,
   * with its lines, and gives it back (docs/specs/variables-pages.md, item 16).
   */
  pageMade: (id: number) => Reversal;
  select: (keys: string[]) => void;
  refresh: () => void;
  notice: (message: string) => void;
}

/**
 * VariableActions
 *
 * Usage:  what the components do with the variables and the colours (engine.variables).
 */
export interface VariableActions {
  /** The selection's colours, with what holds it. */
  selectionColours: () => PaintUse[];
  /** The page's colours, counted by the server. */
  pageColours: () => Promise<UsedColour[]>;
  /** A colour of the section shown in another value while its picker is dragged. */
  live: (target: ColourTarget, rgba: number) => void;
  /** A colour of the section given its value once the picker is let go: one step. */
  apply: (target: ColourTarget, rgba: number) => void;
  /** A colour of the section given a variable's place (item 19): one step. */
  replaceWith: (target: Exclude<ColourTarget, { kind: 'variable' }>, variable: Variable) => void;
  /**
   * A colour of the section made a variable, what uses it then linked (item 19): one step. It goes
   * to the variables page `home`; without one, the server makes "Variables" and the page says so
   * (docs/specs/variables-pages.md, item 16).
   */
  makeVariable: (
    target: Exclude<ColourTarget, { kind: 'variable' }>,
    name: string,
    home?: number,
  ) => void;
  /**
   * A text style made from the selection's texts, their family, weight, size and line height, and
   * those texts linked to it: one step, whose undo takes the style away. It goes to the variables
   * page `home`, as a colour made a variable does.
   */
  makeStyle: (style: VariableStyle, name: string, home?: number) => void;
  /** What uses a colour or a variable on the page selected. */
  selectUsing: (target: ColourTarget) => void;
  /** Variables made, changed or deleted (the Variables panel): one step. */
  save: (changes: readonly VariableChange[], deleted?: readonly Variable[]) => Promise<void>;
  /**
   * The selection's bricks' field linked to a number or a style variable, or cut (null). `alone`
   * false when the same press wrote the variable's value, which is then the history's step: its
   * undo puts the values back, and the server cuts the links of bricks that no longer hold it.
   */
  link: (field: string, variable: number | null, alone?: boolean) => void;
  /** The links of the selection's bricks, by field: the variable, or 'mixed'. */
  links: () => Promise<Map<string, number | 'mixed'>>;
}

/**
 * Reversal
 *
 * Usage:  what undoes a change the server made, and what makes it again, each answered once done.
 */
export interface Reversal {
  undo: () => Promise<unknown>;
  redo: () => Promise<unknown>;
}

// The changes of a variable that put it back as it was
function undoOf(variable: Variable): VariableChange {
  return {
    id: variable.id,
    name: variable.name,
    ord: variable.ord,
    // A test holds no value of its own; a line keeps its page (a move undone puts it back)
    ...(variable.kind === 'test'
      ? {}
      : {
          value:
            variable.kind === 'colour'
              ? hexOf(variable.rgba ?? 0xff)
              : variable.kind === 'number'
                ? (variable.number ?? 0)
                : (variable.style ?? { font: 0, size: 16, lineHeight: 0 }),
        }),
    ...(variable.kind === 'colour'
      ? { dark: variable.dark === undefined ? null : hexOf(variable.dark) }
      : {}),
    ...(variable.home === undefined ? {} : { home: variable.home }),
  };
}

// A variable made again as it was before its deletion: its id and colour kept
function remadeOf(variable: Variable): VariableChange {
  return {
    ...undoOf(variable),
    kind: variable.kind,
    ...(variable.colour === undefined ? {} : { colour: variable.colour }),
    ...(variable.page === undefined ? {} : { page: variable.page }),
  };
}

/**
 * variableActions
 *
 * Args:    host: the board's side
 * Returns: the actions on the variables and the colours
 */
export function variableActions(host: VariablesHost): VariableActions {
  // The colour a selection takes while its picker is dragged: its paint once numbered, and the
  // colour of the selection it stands for
  let drag:
    { from: PaintKey; temporary: number | undefined; keys: string[]; rgba: number } | undefined;
  // The colour of the page shown in another value until the board holds it
  const shownUntil = new Map<string, () => void>();

  // The selection's bricks and all they hold, and its arrows
  const held = (): { bricks: Painted[]; arrows: PaintedArrow[] } => {
    const bricks: Painted[] = [];
    const arrows: PaintedArrow[] = [];

    for (const key of new Set(host.carried())) {
      const fields = host.fieldsOf(key);

      if (fields) {
        bricks.push({ key, fields });
        continue;
      }

      const color = host.arrowColor(key);

      if (color !== undefined) {
        arrows.push({ key, color });
      }
    }

    return { bricks, arrows };
  };

  // What the server is asked, one at a time and in the order it was asked: an undo pressed before a
  // change is answered waits for it
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const asked = queue.then(work);
    queue = asked.catch(() => undefined);
    return asked;
  };

  // A change made by the server, one step of the history at once, not once it is answered: Ctrl+Z
  // pressed meanwhile undoes it, and not the step before it. A change refused leaves a step that
  // does nothing
  const step = (work: () => Promise<Reversal>): Promise<void> => {
    let made: Reversal | undefined;
    const asked = inTurn(async () => {
      made = await work();
    });
    const turn = (way: keyof Reversal) => (): void => {
      void inTurn(async () => {
        await made?.[way]();
      }).catch(() => undefined);
    };
    host.record({ undo: turn('undo'), redo: turn('redo') });
    return asked;
  };

  // A variable set, its undo the values before: one step
  const save = async (
    changes: readonly VariableChange[],
    deleted: readonly Variable[] = [],
  ): Promise<void> => {
    try {
      await step(async () => {
        const before = changes.flatMap((change) => {
          const known = change.id === undefined ? undefined : boardVariables.byId(change.id);
          return known ? [undoOf(known)] : [];
        });
        const saved = await saveVariables(
          changes,
          deleted.map((variable) => variable.id),
        );
        boardVariables.set(saved.variables);
        const made = saved.created;
        const cut = saved.links;
        const madeBefore = changes
          .filter((change) => change.id === undefined)
          .flatMap((change, at) => {
            const id = made[at];
            return id === undefined ? [] : [{ ...change, id }];
          });

        return {
          undo: async () => {
            const back = await saveVariables([...before, ...deleted.map(remadeOf)], made);
            boardVariables.set(back.variables);

            if (cut.length > 0) {
              await saveLinks(cut);
            }
          },
          redo: async () => {
            const again = await saveVariables(
              [...changes.filter((change) => change.id !== undefined), ...madeBefore],
              deleted.map((variable) => variable.id),
            );
            boardVariables.set(again.variables);
          },
        };
      });
    } catch (error) {
      host.notice(error instanceof Error ? error.message : 'The variables were not kept.');
    }

    host.refresh();
  };

  // A paint for a colour: the theme's index when it is one (in the row it is read from), else
  // the board's plain colour, numbered first
  const paintOf = async (rgba: number, row: number): Promise<number> => {
    const theme = Array.from({ length: 8 }, (_, index) => index).find(
      (index) => boardPaints.lightRgba(row, index) === rgba,
    );

    if (theme !== undefined) {
      return theme;
    }

    const known = boardPaints.idOf(rgba);

    if (known !== undefined) {
      return known;
    }

    const id = await registerColour(rgba);
    boardPaints.add(id, rgba);
    return id;
  };

  // The selection's colour given paints, one step open or alone; whether it changed anything
  const recolourSelection = (
    from: PaintKey,
    to: { fill: number; line: number },
    keys?: readonly string[],
  ): boolean => {
    const { bricks, arrows } = held();
    const only = keys ? new Set(keys) : undefined;
    const changes: EditChange[] = [
      ...recolourEdits(only ? bricks.filter(({ key }) => only.has(key)) : bricks, from, to),
      ...recolourArrowEdits(
        only ? arrows.filter(({ key }) => only.has(key)) : arrows,
        from,
        to.line,
      ),
    ];

    if (changes.length > 0) {
      host.apply(changes);
    }

    return changes.length > 0;
  };

  // The texel of a colour of the page shown in another value (its row's alone for a theme's)
  const showOnPage = (colour: PaintKey, rgba: number | undefined): void => {
    const row = colour.row === 'own' ? undefined : colour.row === 'fill' ? FILL_ROW : COLOR_ROW;
    boardPaints.show(row, colour.paint, rgba);
  };

  // A colour of the whole page written by the server, one step; its value shown until then
  const recolourOnPage = (colour: PaintKey, rgba: number, before: number): void => {
    const page = host.page();

    if (page === undefined) {
      return;
    }

    showOnPage(colour, rgba);
    const name = keyName(colour);
    shownUntil.get(name)?.();
    const release = (): void => {
      showOnPage(colour, undefined);
      shownUntil.delete(name);
    };
    shownUntil.set(name, release);

    void step(async () => {
      const done = await recolourPage(page, colour, rgba);
      // The board's own row changed: the description gives it; a rewrite: its bricks
      window.setTimeout(release, done.bricks.length + done.arrows.length > 0 ? 1500 : 600);
      const after: PaintKey = {
        paint: done.paint,
        row: done.paint >= FIRST_BOARD_COLOR ? 'own' : colour.row,
      };
      const rewritten = { bricks: done.bricks, arrows: done.arrows };
      const palette = rewritten.bricks.length + rewritten.arrows.length === 0;

      return {
        undo: () =>
          palette
            ? recolourPage(page, colour, before)
            : recolourPage(page, after, before, rewritten),
        redo: () =>
          palette ? recolourPage(page, colour, rgba) : recolourPage(page, colour, rgba, rewritten),
      };
    }).then(
      () => {
        host.refresh();
      },
      (error: unknown) => {
        release();
        host.notice(error instanceof Error ? error.message : 'This colour was not kept.');
      },
    );
  };

  const live = (target: ColourTarget, rgba: number): void => {
    if (target.kind === 'variable') {
      if (target.variable.colour !== undefined) {
        boardPaints.show(undefined, target.variable.colour, rgba);
      }

      return;
    }

    if (target.kind === 'page') {
      showOnPage(target.colour, rgba);
      return;
    }

    // A selection: its bricks take a colour of their own, numbered once, then its texel follows
    if (drag && keyName(drag.from) === keyName(target.colour)) {
      drag.rgba = rgba;

      if (drag.temporary !== undefined) {
        boardPaints.show(undefined, drag.temporary, rgba);
      }

      return;
    }

    const { bricks, arrows } = held();
    const uses = colourUses(bricks, arrows).find((use) => keyName(use) === keyName(target.colour));

    if (!uses) {
      return;
    }

    const started = { from: target.colour, temporary: undefined, keys: uses.keys, rgba };
    drag = started;
    host.begin();
    // A colour no brick holds, numbered for the drag alone
    const unique = ((Math.floor(Math.random() * 0xffffff) << 8) | 0x01) >>> 0;

    void registerColour(unique).then(
      (id) => {
        if (drag !== started) {
          return;
        }

        boardPaints.add(id, unique);
        boardPaints.show(undefined, id, started.rgba);
        drag.temporary = id;
        recolourSelection(started.from, { fill: id, line: id }, started.keys);
      },
      () => undefined,
    );
  };

  const apply = (target: ColourTarget, rgba: number): void => {
    if (target.kind === 'variable') {
      const variable = target.variable;
      const colour = variable.colour;

      if (variable.rgba === rgba) {
        if (colour !== undefined) {
          boardPaints.show(undefined, colour, undefined);
        }

        return;
      }

      void save([{ id: variable.id, value: hexOf(rgba) }]).finally(() => {
        if (colour !== undefined) {
          boardPaints.show(undefined, colour, undefined);
        }
      });
      return;
    }

    if (target.kind === 'page') {
      if (rgba === target.rgba) {
        showOnPage(target.colour, undefined);
        return;
      }

      recolourOnPage(target.colour, rgba, target.rgba);
      return;
    }

    const started = drag && keyName(drag.from) === keyName(target.colour) ? drag : undefined;
    drag = undefined;

    void Promise.all([paintOf(rgba, FILL_ROW), paintOf(rgba, COLOR_ROW)]).then(
      ([fill, line]) => {
        if (started) {
          if (started.temporary !== undefined) {
            recolourSelection(
              { paint: started.temporary, row: 'own' },
              { fill, line },
              started.keys,
            );
            boardPaints.show(undefined, started.temporary, undefined);
          } else {
            // Let go before the drag's own colour was numbered: its bricks still hold the first
            recolourSelection(started.from, { fill, line }, started.keys);
          }

          host.end();
        } else {
          recolourSelection(target.colour, { fill, line });
        }

        host.refresh();
      },
      (error: unknown) => {
        if (started) {
          host.end();
        }

        host.notice(error instanceof Error ? error.message : 'This colour was not kept.');
      },
    );
  };

  // A colour given a variable's place, one step; `along`, the variable's own making, undone in the
  // same step after the colour is put back and redone before it is given again
  const replaceWith = (
    target: Exclude<ColourTarget, { kind: 'variable' }>,
    variable: Variable,
    along?: Reversal,
  ): void => {
    const paint = variable.colour;
    const page = host.page();

    if (paint === undefined) {
      return;
    }

    if (target.kind === 'selection') {
      const recoloured = recolourSelection(target.colour, { fill: paint, line: paint });

      if (along) {
        const turn = (way: keyof Reversal) => (): void => {
          void inTurn(along[way]).catch(() => undefined);
        };
        const made = { undo: turn('undo'), redo: turn('redo') };

        // Joined to the bricks' step when there is one, else a step of its own
        if (recoloured) {
          host.attach(made);
        } else {
          host.record(made);
        }
      }

      host.refresh();
      return;
    }

    if (page === undefined) {
      return;
    }

    void step(async () => {
      const done = await recolourPage(page, target.colour, { paint });
      const rewritten = { bricks: done.bricks, arrows: done.arrows };

      return {
        undo: async () => {
          await recolourPage(page, { paint, row: 'own' }, target.rgba, rewritten);
          await along?.undo();
        },
        redo: async () => {
          await along?.redo();
          await recolourPage(page, target.colour, { paint }, rewritten);
        },
      };
    }).then(
      () => {
        host.refresh();
      },
      (error: unknown) => {
        host.notice(error instanceof Error ? error.message : 'This colour was not kept.');
      },
    );
  };

  const makeVariable = (
    target: Exclude<ColourTarget, { kind: 'variable' }>,
    name: string,
    home?: number,
  ): void => {
    // Names are a page's own: free among the lines of the page it goes to
    const wanted = freeVariableName(
      name,
      boardVariables.all().filter((variable) => home === undefined || variable.home === home),
    );

    void saveVariables([
      {
        name: wanted,
        kind: 'colour',
        value: hexOf(target.rgba),
        ...(home === undefined ? {} : { home }),
      },
    ]).then(
      (saved) => {
        boardVariables.set(saved.variables);
        const made = saved.variables.find((variable) => variable.id === saved.created[0]);

        if (made) {
          // Its undo takes it away, with the page the server made for it if it made one (the
          // page's deletion takes its lines); its redo gives both back, its id and colour kept
          const pages = saved.createdPages.map((id) => host.pageMade(id));
          const along: Reversal = {
            undo: async () => {
              if (pages.length === 0) {
                boardVariables.set((await saveVariables([], [made.id])).variables);
              }

              for (const page of pages.toReversed()) {
                await page.undo();
              }

              host.refresh();
            },
            redo: async () => {
              for (const page of pages) {
                await page.redo();
              }

              if (pages.length === 0) {
                boardVariables.set((await saveVariables([remadeOf(made)])).variables);
              }

              host.refresh();
            },
          };
          replaceWith(target, made, along);

          if (home === undefined) {
            host.notice(`“${wanted}” is in a new page, “Variables”, at the top of the tree.`);
          }
        }
      },
      (error: unknown) => {
        host.notice(error instanceof Error ? error.message : 'The variable was not made.');
      },
    );
  };

  const makeStyle = (style: VariableStyle, name: string, home?: number): void => {
    const bricks = host
      .selected()
      .map((key) => host.idOf(key))
      .filter((id): id is number => id !== undefined);
    const wanted = freeVariableName(
      name,
      boardVariables.all().filter((variable) => home === undefined || variable.home === home),
    );

    void step(async () => {
      const saved = await saveVariables([
        { name: wanted, kind: 'textStyle', value: style, ...(home === undefined ? {} : { home }) },
      ]);
      boardVariables.set(saved.variables);
      const made = saved.variables.find((variable) => variable.id === saved.created[0]);

      if (!made) {
        throw new Error('The text style was not made.');
      }

      // The texts follow it from now on; their values are already its own
      const asked: Link[] = bricks.map((brick) => ({
        brick,
        field: 'textStyle',
        variable: made.id,
      }));
      const before = asked.length > 0 ? await saveLinks(asked) : [];
      const pages = saved.createdPages.map((id) => host.pageMade(id));

      if (home === undefined) {
        host.notice(`“${wanted}” is in a new page, “Variables”, at the top of the tree.`);
      }

      // Its undo cuts the links, then takes the style away with the page made for it, if one was
      return {
        undo: async () => {
          if (before.length > 0) {
            await saveLinks(before);
          }

          if (pages.length === 0) {
            boardVariables.set((await saveVariables([], [made.id])).variables);
          }

          for (const page of pages.toReversed()) {
            await page.undo();
          }
        },
        redo: async () => {
          for (const page of pages) {
            await page.redo();
          }

          if (pages.length === 0) {
            boardVariables.set((await saveVariables([remadeOf(made)])).variables);
          }

          if (asked.length > 0) {
            await saveLinks(asked);
          }
        },
      };
    }).then(
      () => {
        host.refresh();
      },
      (error: unknown) => {
        host.notice(error instanceof Error ? error.message : 'The text style was not made.');
      },
    );
  };

  const selectUsing = (target: ColourTarget): void => {
    const page = host.page();

    if (target.kind === 'selection') {
      const { bricks, arrows } = held();
      const use = colourUses(bricks, arrows).find(
        (candidate) => keyName(candidate) === keyName(target.colour),
      );
      host.select(use?.keys ?? []);
      return;
    }

    if (page === undefined) {
      return;
    }

    const asked = async (): Promise<{ bricks: number[]; arrows: number[] }> => {
      const lookups = await import('../api/line-lookups.js');
      return target.kind === 'variable'
        ? { bricks: await lookups.fetchVariableBricks(target.variable.id, page), arrows: [] }
        : lookups.fetchPainted(page, target.colour);
    };

    void asked().then(
      ({ bricks, arrows }) => {
        host.select([...bricks.map(keyOf), ...arrows.map(arrowKeyOf)]);
      },
      () => undefined,
    );
  };

  const link = (field: string, variable: number | null, alone = true): void => {
    const bricks = host
      .selected()
      .map((key) => host.idOf(key))
      .filter((id): id is number => id !== undefined);

    if (bricks.length === 0) {
      return;
    }

    const asked: Link[] = bricks.map((brick) => ({ brick, field, variable }));

    const linked = async (): Promise<Reversal> => {
      const before = await saveLinks(asked);
      return { undo: () => saveLinks(before), redo: () => saveLinks(asked) };
    };

    void (alone ? step(linked) : inTurn(linked)).then(
      () => {
        host.refresh();
      },
      (error: unknown) => {
        host.notice(error instanceof Error ? error.message : 'The link was not kept.');
      },
    );
  };

  const links = async (): Promise<Map<string, number | 'mixed'>> => {
    const bricks = host
      .selected()
      .map((key) => host.idOf(key))
      .filter((id): id is number => id !== undefined);
    const found = await fetchLinks(bricks);
    const byField = new Map<string, number | 'mixed'>();

    for (const field of new Set(found.map((one) => one.field))) {
      const of = found.filter((one) => one.field === field);
      const first = of[0]?.variable ?? null;
      const same = of.length === bricks.length && of.every((one) => one.variable === first);
      byField.set(field, same && first !== null ? first : 'mixed');
    }

    return byField;
  };

  return {
    selectionColours: () => {
      const { bricks, arrows } = held();
      const uses = colourUses(bricks, arrows);
      const dragged = drag;

      if (dragged?.temporary === undefined) {
        return uses;
      }

      // While dragged, its bricks hold the drag's own colour: still listed as the colour dragged,
      // so its row and its picker stay open until let go
      const temporary = keyName({ paint: dragged.temporary, row: 'own' });
      const from = keyName(dragged.from);
      const inDrag = uses.find((use) => keyName(use) === temporary);

      if (!inDrag) {
        return uses;
      }

      const kept = uses.filter((use) => keyName(use) !== temporary);
      const original = kept.find((use) => keyName(use) === from);

      if (original) {
        return kept.map((use) =>
          use === original ? { ...use, keys: [...use.keys, ...inDrag.keys] } : use,
        );
      }

      return uses.map((use) => (use === inDrag ? { ...inDrag, ...dragged.from } : use));
    },
    pageColours: async () => {
      const page = host.page();
      return page === undefined
        ? []
        : (await import('../api/line-lookups.js')).fetchPageColours(page);
    },
    live,
    apply,
    replaceWith,
    makeVariable,
    makeStyle,
    selectUsing,
    save,
    link,
    links,
  };
}
