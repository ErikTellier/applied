// The types a column's field offers as they are typed (docs/specs/database-diagram.md, item 6): the
// common ones of one list for every database, in no brand's words, then the page's enums and named types;
// the whole list is looked in as one types. Any other word is accepted: what is typed is always one of the choices, and is never changed into another
// unless it begins it.
import {
  fullName,
  namedAt,
  SQL_TYPES,
  type ColumnDef,
  type TypeDef,
} from '@applied/contracts/database';

/** A type offered: the word a column takes, what it is in a few words, and whether it is the page's
 * own, one of the list, or the word as typed. */
export interface TypeChoice {
  word: string;
  note: string;
  from: 'page' | 'list' | 'typed';
  /** Of the page's, which of the two it is. */
  own?: TypeDef['kind'];
}

/** The choices, and which one Enter takes: -1 for none. */
export interface TypesOffered {
  choices: TypeChoice[];
  taken: number;
}

// Those offered before anything is typed: a longer list would hide the page's own
const COMMON: ReadonlySet<string> = new Set([
  'bigint',
  'integer',
  'numeric',
  'text',
  'varchar',
  'timestamptz',
  'date',
  'boolean',
  'uuid',
  'jsonb',
]);

// What each is, for who does not know the word
const NOTES: Readonly<Record<string, string>> = {
  bigint: 'whole, very large',
  integer: 'whole',
  text: 'any length',
  varchar: 'up to a length',
  boolean: 'yes or no',
  timestamptz: 'an instant',
  timestamp: 'a day and an hour',
  date: 'a day',
  numeric: 'with decimals',
  uuid: 'an identifier',
  jsonb: 'a document',
  smallint: 'whole, small',
  char: 'a set length',
  'double precision': 'measured',
  real: 'measured',
  decimal: 'with decimals',
  float: 'measured',
  money: 'an amount',
  datetime: 'a day and an hour',
  time: 'hour of a day',
  timetz: 'hour and its zone',
  interval: 'a duration',
  json: 'a document',
  xml: 'a document',
  bytea: 'raw bytes',
  blob: 'raw bytes',
  binary: 'raw bytes',
  varbinary: 'raw bytes',
  bit: 'zeros and ones',
  inet: 'a network address',
  tinyint: 'whole, tiny',
  nvarchar: 'up to a length',
};

/**
 * splitType
 *
 * Args:    text: a type as a row shows it ("varchar(80)")
 * Returns: the type, and its length or precision apart, as the server reads an agent's
 */
export function splitType(text: string): Pick<ColumnDef, 'type' | 'size'> {
  const said = text.trim();
  const at = said.indexOf('(');
  const close = said.indexOf(')');

  // "timestamp(3) with time zone" has its precision in the middle: kept whole
  return at <= 0 || (close !== -1 && close !== said.length - 1)
    ? { type: said, size: '' }
    : {
        type: said.slice(0, at).trim(),
        size: said.slice(at + 1, close === -1 ? undefined : close).trim(),
      };
}

/**
 * typesOffered
 *
 * Args:    typed: what is in the field, '' for nothing typed yet; named: the page's enums and named types;
 *          whole: whether the whole list is given for nothing typed, where one cannot type
 * Returns: those that fit, the list's then the page's, each by how well it fits; the word as typed first
 *          when it begins none of them, else last. Of two that fit as well, Enter takes the page's
 */
export function typesOffered(
  typed: string,
  named: readonly TypeDef[],
  whole = false,
): TypesOffered {
  const said = splitType(typed).type;
  const wanted = said.toLowerCase();
  const page = named.map((def, at): TypeChoice => ({
    // A name two schemas have needs its schema to be told
    word: namedAt(def.name, named) === at ? def.name : fullName(def),
    note: 'of this page',
    from: 'page',
    own: def.kind,
  }));
  const list = SQL_TYPES.map((word): TypeChoice => ({
    word,
    note: NOTES[word] ?? '',
    from: 'list',
  }));

  if (wanted === '') {
    return {
      choices: [...list.filter(({ word }) => whole || COMMON.has(word)), ...page],
      taken: -1,
    };
  }

  const choices = [list, page].flatMap((from) =>
    from
      .map((choice) => ({ choice, fit: fitOf(choice.word.toLowerCase(), wanted) }))
      .filter(({ fit }) => fit < NO_FIT)
      .sort((a, b) => a.fit - b.fit),
  );
  const best = Math.min(NO_FIT, ...choices.map(({ fit }) => fit));
  const offered = choices.map(({ choice }) => choice);
  const own = choices.findIndex(({ choice, fit }) => fit === best && choice.from === 'page');
  const taken = own >= 0 ? own : choices.findIndex(({ fit }) => fit === best);

  if (best === EXACT) {
    return { choices: offered, taken };
  }

  const word: TypeChoice = { word: said, note: 'as typed', from: 'typed' };

  return best === BEGINS
    ? { choices: [...offered, word], taken }
    : { choices: [word, ...offered], taken: 0 };
}

const EXACT = 0;
const BEGINS = 1;
const HOLDS = 2;
const LETTERS = 3;
const NO_FIT = 4;

// How well a word fits what is typed: the same, begun by it, holding it, or having its letters in order
function fitOf(word: string, wanted: string): number {
  if (word === wanted) {
    return EXACT;
  }

  if (word.startsWith(wanted)) {
    return BEGINS;
  }

  if (word.includes(wanted)) {
    return HOLDS;
  }

  let at = 0;

  for (const letter of word) {
    at += letter === wanted[at] ? 1 : 0;
  }

  return at === wanted.length ? LETTERS : NO_FIT;
}
