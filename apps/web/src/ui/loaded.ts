// A component fetched outside the first script, then drawn at once. React.lazy would do, but for
// what a key opens: the first time, it shows the fallback and keeps it 300 ms even when the code is
// already there, and the letters typed meanwhile go to the board, as its tools' keys. So what
// Ctrl+K and Ctrl+F open is kept here once fetched, and drawn in the very render that opens it.
import {
  createElement,
  useEffect,
  useState,
  type Attributes,
  type ComponentType,
  type ReactElement,
} from 'react';

/**
 * loadedOnce
 *
 * Args:    fetched: imports the component; fallback: what stands in its place until it is there
 * Returns: `load`, which fetches it ahead of its need, and `Slot`, the component to draw: the one
 *          fetched, with the props given, or the fallback
 */
export function loadedOnce<P extends object>(
  fetched: () => Promise<ComponentType<P>>,
  fallback: ReactElement | null = null,
): { load: () => Promise<void>; Slot: (props: P) => ReactElement | null } {
  let component: ComponentType<P> | undefined;
  const load = async (): Promise<void> => {
    component ??= await fetched();
  };

  function Slot(props: P): ReactElement | null {
    const [, setReady] = useState(component !== undefined);

    // Opened before it came: drawn as soon as it does
    useEffect(() => {
      void load().then(() => {
        setReady(true);
      });
    }, []);

    return component ? createElement(component, props as P & Attributes) : fallback;
  }

  return { load, Slot };
}
