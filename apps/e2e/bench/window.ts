// The bench's window (docs/specs/notebook.md): 1 280 × 800, the same as before the notebook's
// shell, so the frame figures stay comparable with the baseline. The board is what the shell
// leaves of it: the lists take the left, the title bar and ribbon the top. A larger window that
// kept the board at 1 280 × 800 was tried: composing its extra pixels at 180 Hz doubled the frame
// intervals of the busiest scenarios, a cost of the window and not of the board.

// The window measured
export const VIEWPORT = { width: 1280, height: 800 };

// Where the board starts in the window: after the notebook's lists, under the title bar and ribbon
const BOARD_ORIGIN = { x: 412, y: 128 };

// The board's centre in the window, where the wheel zooms
export const BOARD_CENTRE = {
  x: BOARD_ORIGIN.x + (VIEWPORT.width - BOARD_ORIGIN.x) / 2,
  y: BOARD_ORIGIN.y + (VIEWPORT.height - BOARD_ORIGIN.y) / 2,
};

// How much narrower the board is than the window it filled before the shell: a fitted view is as
// much smaller
export const BOARD_SHRINK = VIEWPORT.width / (VIEWPORT.width - BOARD_ORIGIN.x);
