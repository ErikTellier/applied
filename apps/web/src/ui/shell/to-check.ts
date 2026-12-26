// What the tree's search lists when "to check" is typed in it (docs/specs/one-simple-app.md, item 8): what may be
// wrong anywhere in the project. On the database pages, the slips the server finds; on every page, the lines
// that cannot be calculated and the tests that do not hold. What is only not described yet comes last, in a
// group of its own: a real database may have hundreds. Fetched with the first such search.
import { readDefinition, readPageDef, NO_PAGE } from '@applied/contracts/database';
import { DEFAULT_PAGE_TITLE } from '@applied/contracts/title';
import { readPageDatabase, type PageDatabase, type PageMark } from '../../api/database.js';
import { waiting } from '../../api/lines.js';
import type { Notebook } from '../../api/notebook.js';
import type { Variable } from '../../api/variables.js';
import { nameOf } from '../../board/lines.js';
import { UNSAID } from '../../database/slips.js';
import type { Pick } from '../found-text.js';
import { lineOfMark } from '../inspector/database/mark-line.js';
import { checkPage } from '../variables-page/line-deps.js';

/** One thing to check: what it is on, what is wrong with it, where it is. */
export interface ToCheck {
  key: string;
  label: string;
  under: string;
  pick: Pick;
}

// What each rule finds, in a word
const RULES: Readonly<Record<string, string>> = {
  sameName: 'same name',
  noKey: 'no key',
  noType: 'no type',
  typesDiffer: 'types differ',
  notThere: 'not there',
  filterOff: 'filter off',
  noRule: 'no rule',
  notFiltered: 'rows not filtered',
  [UNSAID]: 'not described',
};

type Box = NonNullable<Pick['box']>;

const around = (boxes: readonly Box[]): Box | undefined => {
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));

  return boxes.length === 0
    ? undefined
    : {
        x,
        y,
        width: Math.max(...boxes.map((box) => box.x + box.width)) - x,
        height: Math.max(...boxes.map((box) => box.y + box.height)) - y,
      };
};

// A mark as listed, undefined once what it is on is gone
function rowOf(page: number, title: string, database: PageDatabase, mark: PageMark, at: number) {
  const blocks = [...database.tables, ...database.views, ...database.types];
  const relation = database.relations.find(({ id }) => id === mark.arrow);
  const ids = relation ? [relation.from, relation.to] : [mark.brick];
  const on = blocks.filter(({ id }) => ids.includes(id));
  const defOf = (id: number | undefined) => {
    const text = blocks.find((block) => block.id === id)?.definition;
    const def = text === undefined ? null : readDefinition(text);
    return def?.kind === 'table' || def?.kind === 'view' ? def : undefined;
  };
  const def = defOf(relation ? relation.from : mark.brick);
  const column = def?.columns.find(({ id }) => id === mark.column)?.name;
  const object = relation
    ? `a#${String(relation.id)}`
    : mark.brick === undefined
      ? undefined
      : `#${String(mark.brick)}`;
  const name = [def ? def.name + (column === undefined ? '' : `.${column}`) : '', mark.name ?? '']
    .filter((one) => one !== '')
    .join(' ');
  const box = around(on);
  const line = lineOfMark(mark, readPageDef(database.page) ?? NO_PAGE, (key) =>
    defOf(Number(key.slice(1))),
  );

  if (name === '' || (object !== undefined && !box)) {
    return undefined;
  }

  return {
    key: `check-${String(page)}-${String(at)}`,
    label: name,
    under: `${RULES[mark.rule] ?? mark.text} · ${title}`,
    pick: {
      page,
      ...(object === undefined || !box ? {} : { object, box }),
      ...(mark.column === undefined ? {} : { column: mark.column }),
      ...(line ? { line } : {}),
    },
  } satisfies ToCheck;
}

/**
 * toCheck
 *
 * Args:    notebook: the project's pages; variables: its lines, with their results; page: the page shown, whose
 *          own come first; signal: to give up; read: the API's (a fake in the tests)
 * Returns: what may be wrong, then what is not described; a page that does not answer is left out
 */
export async function toCheck(
  notebook: Notebook,
  variables: readonly Variable[],
  page: number,
  signal?: AbortSignal,
  read: typeof readPageDatabase = readPageDatabase,
): Promise<{ wrong: ToCheck[]; unsaid: ToCheck[] }> {
  const titles = new Map(
    notebook.pages.map(({ id, title }) => [id, title === '' ? DEFAULT_PAGE_TITLE : title]),
  );
  const wrong: ToCheck[] = [];
  const unsaid: ToCheck[] = [];
  const databases = await Promise.all(
    notebook.pages
      .filter(({ kind }) => kind === 'database')
      .map(async ({ id }) => ({ id, database: await read(id, signal).catch(() => undefined) })),
  );

  for (const { id, database } of databases) {
    database?.marks.forEach((mark, at) => {
      const row = rowOf(id, titles.get(id) ?? '', database, mark, at);

      if (row) {
        (mark.rule === UNSAID ? unsaid : wrong).push(row);
      }
    });
  }

  const failing = [
    ...checkPage(variables).failing,
    ...variables.flatMap((line) =>
      line.kind !== 'test' && line.result?.error !== undefined && !waiting(line.result)
        ? [{ line, why: line.result.error }]
        : [],
    ),
  ];

  for (const { line, why } of failing) {
    const home = line.home ?? page;
    wrong.push({
      key: `check-line-${String(line.id)}`,
      label: nameOf(line),
      under: [why, titles.get(home)].filter((one) => one !== undefined).join(' · '),
      pick: { page: home, variable: line.id },
    });
  }

  // The page shown first, each page's in their order
  const here = (rows: ToCheck[]): ToCheck[] => [
    ...rows.filter(({ pick }) => pick.page === page),
    ...rows.filter(({ pick }) => pick.page !== page),
  ];
  return { wrong: here(wrong), unsaid: here(unsaid) };
}
