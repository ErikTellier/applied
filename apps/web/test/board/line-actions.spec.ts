// @vitest-environment jsdom
// The variables pages' changes as the page goes (src/board/line-actions.ts): what waited for an answer leaves at once,
// once, though the desktop app's page stays a moment and is answered.
import { lineActionsOf } from '../../src/board/line-actions.js';
import type { LinesHost } from '../../src/board/lines.js';

const answer = { variables: [], sections: [], created: [], filled: [], createdSections: [] };
const settle = () => new Promise((done) => setTimeout(done, 20));

describe('lineActionsOf', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends what waits as the page goes, each line as it was left, and never twice', async () => {
    const answers: (() => void)[] = [];
    const sent = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
      () =>
        new Promise<Response>((done) => {
          answers.push(() => {
            done(Response.json(answer));
          });
        }),
    );
    vi.stubGlobal('fetch', sent);
    const host = { record: vi.fn(), forget: vi.fn(), notice: vi.fn() } as unknown as LinesHost;
    const { save } = lineActionsOf(host);
    const bodies = () =>
      sent.mock.calls.map(
        ([, init]) => (JSON.parse(init.body as string) as { variables: unknown[] }).variables,
      );
    const first = save({ lines: [{ id: 1, input: '= 1' }] });
    void save({ lines: [{ id: 2, input: '= 2', note: 'kept' }] });
    void save({ lines: [{ id: 2, input: '= 3' }] });
    await settle();
    expect(bodies()).toEqual([[{ id: 1, input: '= 1' }]]);

    window.dispatchEvent(new Event('pagehide'));
    void save({ lines: [{ id: 4, input: '= 4 +' }] });
    const all = [
      [{ id: 1, input: '= 1' }],
      [{ id: 2, note: 'kept' }],
      [{ id: 2, input: '= 3' }],
      [{ id: 4, input: '= 4 +' }],
    ];
    expect(bodies()).toEqual(all);
    expect(sent.mock.calls.every(([, init]) => init.keepalive === true)).toBe(true);

    for (const done of answers) {
      done();
    }

    await first;
    await settle();
    expect(bodies()).toEqual(all);
  });
});
