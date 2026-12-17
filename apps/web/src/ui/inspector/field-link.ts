// A number field's link to a variable (docs/specs/variables-and-prefabs.md, items 11 and 12): the
// variable the selection's field follows, read from the server once for all the fields of the
// inspector, again at each change of the objects; and what links the field, or cuts its link.
// Typing a value cuts it too: the server cuts a link whose brick no longer holds its value.
import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Variable } from '../../api/variables.js';
import { boardVariables, type VariableActions } from '../../board/variables.js';
import { usePageDesign } from '../page-design.js';

// The links read last, shared by the fields drawn at once: one request for all of them
let asked: { at: number; links: Promise<Map<string, number | 'mixed'>> } | undefined;
// How long a reading is shared, in ms
const SHARED_MS = 150;

const linksOf = (actions: VariableActions): Promise<Map<string, number | 'mixed'>> => {
  const now = performance.now();

  if (!asked || now - asked.at > SHARED_MS) {
    asked = { at: now, links: actions.links().catch(() => new Map()) };
  }

  return asked.links;
};

/**
 * FieldLink
 *
 * Usage:  a field's link: the variable it follows ('mixed' when the selection's differ), the
 *         variables of its kind, and what links it (null cuts it).
 */
export interface FieldLink {
  linked: Variable | 'mixed' | undefined;
  choices: readonly Variable[];
  link: (variable: number | null) => void;
}

/**
 * useFieldLink
 *
 * Args:    field: the variable field ("width", "corners", "textSize", …), undefined for none
 * Returns: its link, undefined without a board or a field
 */
export function useFieldLink(field: string | undefined): FieldLink | undefined {
  const { variables: actions, watch } = usePageDesign();
  const variables = useSyncExternalStore(
    (listener) => boardVariables.subscribe(listener),
    () => boardVariables.all(),
  );
  const [linked, setLinked] = useState<number | 'mixed' | undefined>(undefined);

  useEffect(() => {
    if (!actions || field === undefined) {
      return undefined;
    }

    let live = true;
    let timer: number | undefined;
    const read = (): void => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void linksOf(actions).then((links) => {
          if (live) {
            setLinked(links.get(field));
          }
        });
      }, 120);
    };

    read();
    const stop = watch?.(read);

    return () => {
      live = false;
      window.clearTimeout(timer);
      stop?.();
    };
  }, [actions, watch, field]);

  if (!actions || field === undefined) {
    return undefined;
  }

  const kind = field === 'textStyle' ? 'textStyle' : 'number';

  return {
    linked:
      linked === 'mixed'
        ? 'mixed'
        : linked === undefined
          ? undefined
          : variables.find((variable) => variable.id === linked),
    choices: variables.filter((variable) => variable.kind === kind),
    link: (variable) => {
      asked = undefined;
      setLinked(variable ?? undefined);
      actions.link(field, variable);
    },
  };
}
