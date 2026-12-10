// The groups' rules (docs/specs/groups.md): which unit a click picks, Ctrl+G and Ctrl+Shift+G on
// paths, a paste's new ids, and the page's reserved ids.
import { describe, expect, it } from 'vitest';
import { GROUP_BLOCK, GroupIds } from '../../src/board/group-ids.js';
import {
  grouped,
  remapped,
  soleGroup,
  ungrouped,
  unitOf,
  unitsOf,
  within,
} from '../../src/board/groups.js';

describe('groups', () => {
  it('picks the outermost group, or the child inside a scope', () => {
    expect(unitOf([7, 3], [])).toBe(7);
    expect(within([7, 3], [7])).toBe(true);
    expect(unitOf([7, 3], [7])).toBe(3);
    expect(unitOf([7], [7])).toBeUndefined();
    expect(within([8, 3], [7])).toBe(false);
    expect(within([], [7])).toBe(false);
  });

  it('counts the objects of a selection and finds the group it is', () => {
    expect(unitsOf([[1], [1], []], [])).toBe(2);
    expect(soleGroup([[1], [1, 2]], [])).toBe(1);
    expect(soleGroup([[1], []], [])).toBeUndefined();
    expect(
      soleGroup(
        [
          [1, 2],
          [1, 2],
        ],
        [1],
      ),
    ).toBe(2);
  });

  it('groups two objects or more, below the scope, and refuses past the depth', () => {
    expect(grouped([[1], [1], []], [], 9)).toEqual([[9, 1], [9, 1], [9]]);
    expect(grouped([[5, 1], [5]], [5], 9)).toEqual([
      [5, 9, 1],
      [5, 9],
    ]);
    expect(grouped([[1], [1]], [], 9)).toBeUndefined();
    expect(grouped([Array.from({ length: 16 }, (_, i) => i + 1), []], [], 99)).toBeUndefined();
  });

  it('ungroups the groups below the scope, nested ones kept', () => {
    expect(ungrouped([[9, 1], [9], []], [])).toEqual([[1], [], []]);
    expect(ungrouped([[5, 9, 1]], [5])).toEqual([[5, 1]]);
    expect(ungrouped([[], []], [])).toBeUndefined();
  });

  it('gives a paste new ids, the same old one the same new one', () => {
    let next = 100;
    expect(
      remapped(
        [
          [1, 2],
          [1, 3],
        ],
        () => next++,
      ),
    ).toEqual([
      [100, 101],
      [100, 102],
    ]);
  });
});

describe('GroupIds', () => {
  it('hands out a reserved block, and asks for the next one before it runs out', async () => {
    const asked: number[] = [];
    let first = 1;
    const ids = new GroupIds((count) => {
      asked.push(count);
      const block = { first, count };
      first += count;
      return Promise.resolve(block);
    });

    expect(ids.take()).toBeUndefined();
    await ids.ready();
    expect(ids.take()).toBe(1);
    expect(ids.take()).toBe(2);

    // Down to 16 left: the next take asks for a block, and still hands out one of these
    for (let i = 0; i < GROUP_BLOCK - 18; i++) {
      ids.take();
    }

    expect(ids.take()).toBe(GROUP_BLOCK - 15);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(asked.length).toBe(2);
    expect(ids.take()).toBe(GROUP_BLOCK + 1);
  });
});
