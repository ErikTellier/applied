// The name of what is selected (docs/specs/one-simple-app.md, item 6): kept when an object just drawn gets its id.
import { expect, it } from 'vitest';
import { chosenName } from '../../src/ui/inspector/chosen-name.js';

it('keeps its name when an object is saved, and changes it for others', () => {
  const now = (key: string): string => (key === 'new-1' ? '#7' : key);
  const drawn = chosenName(['new-1'], now);
  expect(chosenName(['#7'], now)).toBe(drawn);
  expect(chosenName(['#7', '#8'], now)).toBe('#7 #8');
  expect(chosenName(['#8'], now)).toBe('#8');
  expect(chosenName([], now)).toBe('');
});
