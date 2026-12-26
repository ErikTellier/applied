// What a new project may start from (docs/specs/one-simple-app.md, item 13): the pages each start has
// ready, empty, in their order. Data alone, so that a start is changed or added here.
import type { NewPage } from '../api/project.js';

/** A start: its name, and its pages, the first a whiteboard. */
export interface ProjectStart {
  name: string;
  pages: readonly NewPage[];
}

/** The starts, the first the one Enter takes. */
export const PROJECT_STARTS: readonly ProjectStart[] = [
  {
    name: 'Software',
    pages: [
      { title: 'The system', kind: 'whiteboard' },
      { title: 'The data', kind: 'database' },
      { title: 'The plan', kind: 'whiteboard' },
    ],
  },
  {
    name: 'Object',
    pages: [
      { title: 'The idea', kind: 'whiteboard' },
      { title: 'The parts', kind: 'whiteboard' },
      { title: 'The numbers', kind: 'variables' },
    ],
  },
  {
    name: 'Organisation',
    pages: [
      { title: 'Who does what', kind: 'whiteboard' },
      { title: 'How it goes', kind: 'whiteboard' },
      { title: 'The plan', kind: 'whiteboard' },
    ],
  },
  { name: 'Nothing', pages: [{ title: 'Page 1', kind: 'whiteboard' }] },
];
