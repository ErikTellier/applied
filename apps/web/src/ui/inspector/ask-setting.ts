// A setting asked for from out of the panel, by Ctrl+K (docs/specs/one-simple-app.md, "One table of settings"):
// kept until the panel of what is chosen, which may still have to open, shows it and gives it the keyboard.
const pending: { name?: string | undefined } = {};
const askers = new Set<() => void>();

/**
 * askSetting
 *
 * Args:    name: a setting's, as its table calls it
 * Purpose: the panel open, or the next one to open, shows it as "Add a setting" would
 */
export function askSetting(name: string): void {
  pending.name = name;

  for (const told of askers) {
    told();
  }
}

/** The setting asked for, taken once, when the panel has it. */
export function askedSetting<S extends { name: string }>(settings: readonly S[]): S | undefined {
  const found = settings.find(({ name }) => name === pending.name);

  if (found) {
    pending.name = undefined;
  }

  return found;
}

/** A panel told of a setting asked for while it is open. */
export function onSettingAsked(told: () => void): () => void {
  askers.add(told);
  return () => {
    askers.delete(told);
  };
}
