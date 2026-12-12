// A note's card on a whiteboard (docs/specs/notes.md, item 4): its first lines as plain text, the
// Markdown's marks taken away, blank lines, tables' rows and blocks' fences dropped, cut short with an ellipsis.
import { describe, expect, it } from 'vitest';
import { plainExcerpt } from '../../src/board/board-portals.js';

describe('plainExcerpt', () => {
  it("takes away the Markdown's marks and blank lines", () => {
    expect(
      plainExcerpt(
        '# First law\n\nEnergy is **kept**, never _made_.\n- [ ] Read ch. 2\n| a | b |\n| --- | --- |\n1. `dU = dQ - dW`\n> See [the course](page:4)\n---',
      ),
    ).toBe('First law\nEnergy is kept, never made.\nRead ch. 2\ndU = dQ - dW\nSee the course');
  });

  it("drops a callout's type, keeps its title", () => {
    expect(plainExcerpt('> [!TIP]\n> Tack the corners\n> [!WARNING]- Fumes')).toBe(
      'Tack the corners\nFumes',
    );
  });

  it('cuts a long text short with an ellipsis', () => {
    const cut = plainExcerpt('word '.repeat(100));

    expect(cut).toHaveLength(200);
    expect(cut.endsWith('…')).toBe(true);
  });
});
