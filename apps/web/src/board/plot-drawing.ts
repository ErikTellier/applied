// What a board that holds a plot fetches (plot-code.ts), in one piece: the plots' layer, the numbers along their axes,
// for the texts, and whether a pointer is over one's curves. Nothing of the first script imports it but by its type.
export { BoardPlots } from './board-plots.js';
export { overPlot } from './plot-view.js';
export { marksOf, NUMBER_SIZE, plotAreaOf, plotIn, shownIn } from './plots.js';
