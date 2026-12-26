// What is selected, by a name that stays while it is the same objects (docs/specs/one-simple-app.md, item 6): one just
// drawn gets its id once it is saved, and the settings asked for meanwhile, or the words being typed in "Add a
// setting", must not be forgotten for that.

let last: { keys: readonly string[]; name: string } = { keys: [], name: '' };

/**
 * chosenName
 *
 * Args:    keys: the objects selected; keyNow: the key an object has now, from one it had
 * Returns: their name, the one given before when they are the same objects under the keys they have now
 */
export function chosenName(keys: readonly string[], keyNow: (key: string) => string): string {
  const now = new Set(keys);
  const same =
    keys.length === last.keys.length &&
    last.keys.every((key) => now.has(key) || now.has(keyNow(key)));

  if (!same) {
    last = { keys, name: keys.join(' ') };
  }

  return last.name;
}
