// What a page with tables fetches (board/plot-code.ts), in one piece: its model, its drawing and its
// edits (docs/specs/database-diagram.md). Nothing of the first script imports it but by its type.
export { BoardDatabase } from './board-database.js';
export { DatabaseDesk } from './editing/desk.js';
export { joinWritten, writtenSize, writtenTable } from './written-table.js';
