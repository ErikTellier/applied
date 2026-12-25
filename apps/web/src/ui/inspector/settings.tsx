// What a panel shows of its settings (docs/specs/one-simple-app.md, items 6 and 7): those everyone uses,
// those that differ from their default, and those asked for by "Add a setting", the field at its foot that
// finds every other one by its name or by a word one would use for it. Each kind of panel gives its own
// table of settings (settings-table.ts, database/settings.ts); its sections ask here whether a part of them
// is shown. What was asked for is forgotten when something else is selected.
import {
  createContext,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { askedSetting, onSettingAsked } from './ask-setting.js';
import { PlusIcon } from './controls.js';
import './settings.css';

/**
 * Setting
 *
 * Usage:  one setting of a panel that is not always shown, `C` being what the panel is about.
 * Fields:
 *   - name, words: what it is called, and the other words that find it
 *   - part:    the part of the panel that shows it, several settings may share one
 *   - control: how the name of its control starts: it has the keyboard once it is chosen; empty where it
 *              only shows something
 *   - applies: whether what is selected takes it
 *   - used:    whether it is past its default there: it is then shown without being asked for
 *   - start:   what choosing it does at once, where showing its control alone would change nothing
 */
export interface Setting<C> {
  name: string;
  words: string;
  part: string;
  control: string;
  applies: (of: C) => boolean;
  used: (of: C) => boolean;
  start?: ((of: C) => void) | undefined;
}

// What takes the keyboard in a panel; a file's field is never seen, its button is
const CONTROLS = 'button, input:not([type="file"]), textarea, select';

// Where a panel has no table, as when a section is drawn alone in a test: everything is shown
const ShownContext = createContext<(part: string) => boolean>(() => true);

/**
 * useShown
 *
 * Returns: whether a part of the panel is shown, by its name
 */
export const useShown = (): ((part: string) => boolean) => useContext(ShownContext);

/**
 * Quiet
 *
 * Args:    children: sections drawn out of a panel, in the card of an object's bar
 * Returns: them with what everyone uses alone
 */
export const Quiet = ({ children }: { children: ReactNode }): ReactElement => (
  <ShownContext value={() => false}>{children}</ShownContext>
);

/**
 * Part
 *
 * Args:    part: a part of the panel, by its name, undefined for one always shown; children: its controls
 * Returns: them, when the part is shown
 */
export function Part({
  part,
  children,
}: {
  part: string | undefined;
  children: ReactNode;
}): ReactNode {
  const shows = useShown();
  return part === undefined || shows(part) ? children : null;
}

// Accents and capitals are not part of a word typed
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * findSettings
 *
 * Args:    settings: those that apply; typed: the words typed
 * Returns: the settings where each word typed starts a word of theirs, those it starts the name of first;
 *          all of them for no word
 */
export function findSettings<C>(
  settings: readonly Setting<C>[],
  typed: string,
): readonly Setting<C>[] {
  const words = plain(typed).split(/\s+/u).filter(Boolean);

  if (words.length === 0) {
    return settings;
  }

  const startsIn = (text: string, word: string): boolean =>
    plain(text)
      .split(/[^\p{L}\p{N}]+/u)
      .some((one) => one.startsWith(word));
  const found = settings.filter(({ name, words: others }) =>
    words.every((word) => startsIn(`${name} ${others}`, word)),
  );
  const named = found.filter(({ name }) => words.every((word) => startsIn(name, word)));
  return [...named, ...found.filter((one) => !named.includes(one))];
}

/**
 * WithSettings
 *
 * Args:    about: what is selected, by a key: another one forgets what was asked for; settings: the
 *          panel's table; of: what the panel is about, as the table reads it; children: its sections
 * Returns: the sections, each part shown or not, then "Add a setting" when some setting applies
 */
export function WithSettings<C>({
  about,
  settings,
  of,
  children,
}: {
  about: string;
  settings: readonly Setting<C>[];
  of: C;
  children: ReactNode;
}): ReactElement {
  const [asked, setAsked] = useState<{ about: string; parts: ReadonlySet<string> }>({
    about,
    parts: new Set(),
  });
  // The control to give the keyboard to, once its part is drawn
  const [wanted, setWanted] = useState<{ control: string } | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const applying = settings.filter((one) => one.applies(of));
  const parts = new Set(applying.filter((one) => one.used(of)).map(({ part }) => part));

  if (asked.about === about) {
    for (const part of asked.parts) {
      parts.add(part);
    }
  }

  const choose = (one: Setting<C>): void => {
    setAsked({
      about,
      parts: new Set([...(asked.about === about ? asked.parts : []), one.part]),
    });
    one.start?.(of);
    setWanted({ control: one.control });
  };

  // One asked for by Ctrl+K, before the panel opened or since
  useEffect(() => {
    const take = (): void => {
      const one = askedSetting(applying);

      if (one) {
        choose(one);
      }
    };
    take();
    return onSettingAsked(take);
  });

  useEffect(() => {
    if (wanted?.control) {
      const control = [...(root.current?.querySelectorAll<HTMLElement>(CONTROLS) ?? [])].find(
        (one) => (one.getAttribute('aria-label') ?? one.textContent).startsWith(wanted.control),
      );
      control?.focus();
      control?.scrollIntoView({ block: 'nearest' });
    }
  }, [wanted]);

  return (
    <div ref={root} className="insp-settings">
      <ShownContext value={(part) => parts.has(part)}>{children}</ShownContext>
      {applying.length > 0 && (
        <AddSetting key={about} settings={applying} shown={parts} choose={choose} />
      )}
    </div>
  );
}

// The field: what is typed finds a setting, the arrows go through those found, Enter takes one. Without a
// word, those not shown yet; with one, every one it finds: choosing one already there goes to it
function AddSetting<C>({
  settings,
  shown,
  choose,
}: {
  settings: readonly Setting<C>[];
  shown: ReadonlySet<string>;
  choose: (setting: Setting<C>) => void;
}): ReactElement {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [at, setAt] = useState(0);
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const open = typed !== undefined;
  const found = !open
    ? []
    : findSettings(
        typed.trim() === '' ? settings.filter(({ part }) => !shown.has(part)) : settings,
        typed,
      );
  const take = (setting: Setting<C> | undefined): void => {
    if (setting) {
      setTyped(undefined);
      setAt(0);
      choose(setting);
    }
  };

  useEffect(() => {
    list.current?.children[at]?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  return (
    <div className="insp-add-setting">
      <label className="insp-field">
        <span className="insp-lead" aria-hidden="true">
          <PlusIcon />
        </span>
        <input
          type="text"
          role="combobox"
          aria-label="Add a setting"
          aria-expanded={open}
          aria-controls={id}
          aria-activedescendant={found[at] ? `${id}-${String(at)}` : undefined}
          placeholder="Add a setting"
          autoComplete="off"
          spellCheck={false}
          value={typed ?? ''}
          onFocus={() => {
            setTyped('');
          }}
          onBlur={() => {
            setTyped(undefined);
            setAt(0);
          }}
          onChange={(event) => {
            setTyped(event.target.value);
            setAt(0);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();

            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              const step = event.key === 'ArrowDown' ? 1 : -1;
              setAt(found.length === 0 ? 0 : (at + step + found.length) % found.length);
            } else if (event.key === 'Enter') {
              event.preventDefault();
              take(found[at]);
            } else if (event.key === 'Escape') {
              event.currentTarget.blur();
            }
          }}
        />
      </label>
      {open && (
        <ul ref={list} id={id} role="listbox" aria-label="Settings" className="insp-setting-list">
          {found.map((one, index) => (
            <li
              key={one.name}
              id={`${id}-${String(index)}`}
              role="option"
              aria-selected={index === at}
              onPointerEnter={() => {
                setAt(index);
              }}
              // Before the field is left, which closes the list
              onMouseDown={(event) => {
                event.preventDefault();
                take(one);
              }}
            >
              {one.name}
            </li>
          ))}
          {found.length === 0 && (
            <li className="insp-muted" role="presentation">
              No setting has this name.
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
