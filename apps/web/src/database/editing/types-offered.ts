// The types a column's field offers as they are typed (docs/specs/database-diagram.md, item 6): the
// page's enums and named types first, then one list for every database, in no brand's words. Any other
// word is accepted: what is typed is always one of the choices, and is never changed into another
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
}

/** The choices, and which one Enter takes: -1 for none. */
export interface TypesOffered {
  choices: TypeChoice[];
  taken: number;
}

// What each is, for who does not know the word
const NOTES: Readonly<Record<string, string>> = {
  bigint: 'a large whole number',
  integer: 'a whole number',
  text: 'any length',
  varchar: 'up to a length',
  boolean: 'true or false',
  timestamptz: 'an instant',
  timestamp: 'a date and an hour',
  date: 'a day',
  numeric: 'an exact number',
  uuid: 'an identifier',
  jsonb: 'a document',
  smallint: 'a small whole number',
  char: 'a set length',
  'double precision': 'a measured number',
  real: 'a measured number',
  decimal: 'an exact number',
  float: 'a measured number',
  money: 'an amount',
  datetime: 'a date and an hour',
  time: 'hour of a day',
  timetz: 'hour of a day, with its zone',
  interval: 'a duration',
  json: 'a document',
  xml: 'a document',
  bytea: 'raw bytes',
  blob: 'raw bytes',
  binary: 'raw bytes',
  varbinary: 'raw bytes',
  bit: 'zeros and ones',
  inet: 'a network address',
  tinyint: 'a tiny whole number',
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
 * Args:    typed: what is in the field, '' for nothing typed yet; named: the page's enums and named types
 * Returns: those that fit, the page's before the list's, each by how well it fits; the word as typed
 *          first when it begins none of them, else last
 */
export function typesOffered(typed: string, named: readonly TypeDef[]): TypesOffered {
  const said = splitType(typed).type;
  const wanted = said.toLowerCase();
  const page = named.map((def, at): TypeChoice => ({
    // A name two schemas have needs its schema to be told
    word: namedAt(def.name, named) === at ? def.name : fullName(def),
    note: def.kind === 'enum' ? 'an enum of the page' : 'a type of the page',
    from: 'page',
  }));
  const list = SQL_TYPES.map((word): TypeChoice => ({
    word,
    note: NOTES[word] ?? '',
    from: 'list',
  }));

  if (wanted === '') {
    return { choices: [...page, ...list], taken: -1 };
  }

  const choices = [page, list].flatMap((from) =>
    from
      .map((choice) => ({ choice, fit: fitOf(choice.word.toLowerCase(), wanted) }))
      .filter(({ fit }) => fit < NO_FIT)
      .sort((a, b) => a.fit - b.fit),
  );
  const best = Math.min(NO_FIT, ...choices.map(({ fit }) => fit));
  const offered = choices.map(({ choice }) => choice);

  if (best === EXACT) {
    return { choices: offered, taken: choices.findIndex(({ fit }) => fit === EXACT) };
  }

  const own: TypeChoice = { word: said, note: 'as typed', from: 'typed' };

  return best === BEGINS
    ? { choices: [...offered, own], taken: choices.findIndex(({ fit }) => fit === BEGINS) }
    : { choices: [own, ...offered], taken: 0 };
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
