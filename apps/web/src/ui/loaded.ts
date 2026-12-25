// A component fetched outside the first script, then drawn at once. React.lazy would do, but for
// what a key opens: the first time, it shows the fallback and keeps it 300 ms even when the code is
// already there, and the letters typed meanwhile go to the board, as its tools' keys. So what
// Ctrl+K and Ctrl+F open is kept here once fetched, and drawn in the very render that opens it.
import {
  createElement,
  useEffect,
  useRef,
  useState,
  type Attributes,
  type ComponentType,
  type ReactElement,
} from 'react';
import { keepKeys } from '../board/kept-keys.js';

/**
 * loadedOnce
 *
 * Args:    fetched: imports the component; fallback: what stands in its place until it is there;
 *          field: for what is typed in at once, what matches its field, and what closes it: until the field is there
 *          the keys are kept from the board, and it is closed on Escape or when its code cannot be fetched
 * Returns: `load`, which fetches it ahead of its need, and `Slot`, the component to draw: the one
 *          fetched, with the props given, or the fallback
 */
export function loadedOnce<P extends object>(
  fetched: () => Promise<ComponentType<P>>,
  fallback: ReactElement | null = null,
  field?: { into: string; close: (props: P) => void },
): { load: () => Promise<void>; Slot: (props: P) => ReactElement | null } {
  let component: ComponentType<P> | undefined;
  const load = async (): Promise<void> => {
    component ??= await fetched();
  };

  function Slot(props: P): ReactElement | null {
    const [, setReady] = useState(component !== undefined);
    const shown = useRef(props);

    useEffect(() => {
      shown.current = props;
    });

    // Opened before it came: drawn as soon as it does
    useEffect(() => {
      let gone = false;
      const close = (): void => {
        if (!gone) {
          field?.close(shown.current);
        }
      };
      const giveKeys = field && !component ? keepKeys(field.into, close) : undefined;
      load().then(() => {
        setReady(true);
      }, close);

      return () => {
        gone = true;
        giveKeys?.();
      };
    }, []);

    return component ? createElement(component, props as P & Attributes) : fallback;
  }

  return { load, Slot };
}
