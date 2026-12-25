// The remarks as the tree's search lists them when "remarks" is typed (docs/specs/one-simple-app.md, item 29): the open
// ones of the whole project, then the settled ones, which are shown again from there. Never counted: a number that
// grows is a reproach. Apart from React, for its tests.
import { withoutRuns } from '@applied/contracts/rich-text';
import { readRemarks, type Remark } from '../../api/remarks.js';
import type { Pick } from '../found-text.js';

// How many letters of "remarks" ask for them
const LEAST_LETTERS = 4;
// What is shown around a remark on an empty place of the board, in its units
const AROUND = { width: 640, height: 400 };

/** A group of the search's list. */
export interface RemarkGroup {
  name: string;
  rows: { key: string; label: string; under: string; pick: Pick }[];
  more: false;
  uncounted: true;
}

/**
 * remarkTitle
 *
 * Args:    remark
 * Returns: what it says first, on one line, its links as their words
 */
export const remarkTitle = ({ texts }: Remark): string =>
  withoutRuns(texts[0]?.text ?? '')
    .split(/\s+/u)
    .join(' ');

/**
 * asksRemarks
 *
 * Args:    words: as typed in the search
 * Returns: whether they are "remarks", or its first letters
 */
export const asksRemarks = (words: string): boolean =>
  words.length >= LEAST_LETTERS && 'remarks'.startsWith(words.toLowerCase());

/**
 * remarkRows
 *
 * Args:    remarks: the project's
 * Returns: the open ones then the settled ones, each leading to its page, where it is and its thread
 */
export function remarkRows(remarks: readonly Remark[]): RemarkGroup[] {
  const rows = (settled: boolean): RemarkGroup['rows'] =>
    remarks
      .filter((remark) => remark.settled === settled)
      .map((remark) => ({
        key: `remark${String(remark.id)}`,
        label: remarkTitle(remark),
        under: [remark.on ?? '', remark.title].filter((one) => one !== '').join(' · '),
        pick: {
          page: remark.page,
          remark: remark.id,
          box: remark.box ?? {
            x: remark.x - AROUND.width / 2,
            y: remark.y - AROUND.height / 2,
            ...AROUND,
          },
        },
      }));
  const group = (name: string, settled: boolean): RemarkGroup => ({
    name,
    rows: rows(settled),
    more: false,
    uncounted: true,
  });

  return [group('Open remarks', false), group('Settled remarks', true)].filter(
    (one) => one.rows.length > 0,
  );
}

/**
 * findRemarks
 *
 * Args:    words: as typed in the search
 * Returns: the remarks' groups when they are what is asked for, none otherwise
 */
export const findRemarks = async (words: string): Promise<RemarkGroup[]> =>
  asksRemarks(words) ? remarkRows((await readRemarks()).remarks) : [];
