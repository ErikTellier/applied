// The types of write-fixtures.mjs for its test (test/write-fixtures.spec.ts).

/** The cases of each fixture, by its file's name, as the contracts give them now. */
export declare const FIXTURE_CASES: Readonly<Record<string, unknown>>;

/** A chunk's case from its rows: the rows in drawing order, the ids and the bytes (base64). */
export declare function chunkOf(
  name: string,
  cx: number,
  cy: number,
  rows: readonly Record<string, unknown>[],
): {
  ids: number[];
  bricks: ({ text: string; name: string; groups: number[] } & Record<
    string,
    number | string | number[]
  >)[];
  bytes: string;
};
