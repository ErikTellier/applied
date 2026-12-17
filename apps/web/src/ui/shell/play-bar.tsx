// Play's bar (docs/specs/variables-and-prefabs.md, item 34): a thin row at the top of the window while
// the screens are played, with Start again, Back, the screen's size and Close, each named with its
// key. It hides while the mouse rests, and comes back when it moves; the keyboard stays on the screen.
import { useEffect, useState, useSyncExternalStore, type ReactElement } from 'react';
import type { BoardPlay } from '../../board/board-play.js';
import { ActualIcon, CloseIcon, FitIcon, PlayBackIcon, RestartIcon } from './play-icons.js';
import './play-bar.css';

// How long the mouse rests before the bar hides, in ms
const REST_MS = 1_500;

/**
 * PlayBar
 *
 * Args:    play: the engine's Play
 * Returns: the bar while Play runs, nothing otherwise
 */
export function PlayBar({ play }: { play: BoardPlay }): ReactElement | null {
  const state = useSyncExternalStore(play.subscribe, play.get);
  const [shown, setShown] = useState(true);

  useEffect(() => {
    if (!state.playing) {
      return undefined;
    }

    let timer = window.setTimeout(() => {
      setShown(false);
    }, REST_MS);
    const moved = (): void => {
      setShown(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setShown(false);
      }, REST_MS);
    };
    window.addEventListener('pointermove', moved);
    setShown(true);

    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointermove', moved);
    };
  }, [state.playing]);

  if (!state.playing) {
    return null;
  }

  const button = (
    label: string,
    icon: ReactElement,
    run: () => void,
    disabled = false,
  ): ReactElement => (
    <button
      type="button"
      className="play-bar-button"
      aria-label={label}
      title={label}
      disabled={disabled}
      // The screen keeps the keyboard
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={run}
    >
      {icon}
    </button>
  );
  const fit = state.size === 'fit';

  return (
    <div role="toolbar" aria-label="Play" className="play-bar" data-shown={shown || undefined}>
      {button('Start again', <RestartIcon />, () => {
        play.restart();
      })}
      {button(
        'Back (Backspace)',
        <PlayBackIcon />,
        () => {
          play.back();
        },
        !state.canBack,
      )}
      {button(fit ? 'Actual size' : 'Fit to the window', fit ? <ActualIcon /> : <FitIcon />, () => {
        play.setSize(fit ? 'actual' : 'fit');
      })}
      <span className="play-bar-divider" />
      {button('Close (Escape)', <CloseIcon />, () => {
        play.stop();
      })}
    </div>
  );
}
