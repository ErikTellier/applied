// The engine's Play, as the inspector's rows read it. A file of its own: the board's page gives it, and
// must not load the rows with it, for they come with the inspector, at the first selection.
import { createContext } from 'react';
import type { BoardPlay } from '../../board/board-play.js';

/** The engine's Play, for the rows; none where there is no board, as in a panel's test. */
export const PlayContext = createContext<BoardPlay | undefined>(undefined);
