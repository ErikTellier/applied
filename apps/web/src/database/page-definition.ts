// What a page holds that is no block (docs/specs/database-behaviour.md), as this window has it: read with the
// page's database, changed at once here, then written to the page, one writing at a time. Another may have
// changed it meanwhile, an agent or a second window: the server refuses to write over that, and what was changed
// here is put on top of it (page-merge.ts) and sent again. The history's undo goes the same way.
import { NO_PAGE, readPageDef, writePageDef, type PageDef } from '@applied/contracts/database';
import { mergedPage } from './page-merge.js';

// How long after a failure it is sent again
const RETRY_MS = 3_000;

/** The page's own text and its revision, as the server has them. */
export interface PageText {
  text: string;
  rev: number;
}

/** What the server is asked: to write the text over the revision known, whose answer is the new one, 'changed' when
 * it is of another by now, 'refused' when it will never take it, 'gone' without the page; and what it has. Both reject when it is not there. */
export interface PageRoutes {
  write: (text: string, rev: number) => Promise<number | 'changed' | 'refused' | 'gone'>;
  read: () => Promise<PageText>;
}

/**
 * PageDefinition
 *
 * Usage:  one a page: told() what the server says, set() by an edit, merge() by an undo; `def` is what the page
 *         is, settled() once the server has it.
 */
export class PageDefinition {
  // What the server had when it last said it, and what the page is here
  private base: PageDef = NO_PAGE;
  private mine: PageDef = NO_PAGE;
  private revision = -1;
  private sending: Promise<void> | undefined;

  constructor(
    private readonly routes: PageRoutes,
    private readonly changed: () => void,
    private readonly wait: (ms: number) => Promise<void> = (ms) =>
      new Promise((resolve) => {
        setTimeout(resolve, ms);
      }),
  ) {}

  /** What the page holds now. */
  get def(): PageDef {
    return this.mine;
  }

  /** The last revision the server told, -1 before any. */
  get rev(): number {
    return this.revision;
  }

  /**
   * told
   *
   * Args:    said: the page's text and its revision, as just read
   * Purpose: taken as it is, unless something changed here is on its way, which will meet it there, or it is older
   *          than what is known
   */
  told({ text, rev }: PageText): void {
    if (!this.sending && rev > this.revision) {
      this.take({ text, rev });
      this.become(this.base);
    }
  }

  /** The page changed by an edit made on `def`. */
  set(def: PageDef): void {
    this.become(def);
    this.send();
  }

  /** What changed between two of its states done on what it is now: an undo, from after to before. */
  merge(from: PageDef, to: PageDef): void {
    this.set(mergedPage(from, to, this.mine));
  }

  /** Settles once the server has what was changed here, or refused it. */
  async settled(): Promise<void> {
    await this.sending;
  }

  private become(def: PageDef): void {
    if (writePageDef(def) !== writePageDef(this.mine) || def.next !== this.mine.next) {
      this.mine = def;
      this.changed();
    }
  }

  private take({ text, rev }: PageText): void {
    this.base = readPageDef(text) ?? NO_PAGE;
    this.revision = rev;
  }

  private send(): void {
    this.sending ??= this.sendAll().finally(() => {
      this.sending = undefined;

      // Changed as the last answer was being heard
      if (this.unsent) {
        this.send();
      }
    });
  }

  private get unsent(): boolean {
    return writePageDef(this.mine) !== writePageDef(this.base);
  }

  // Until the server has what is here: what changes while it is written is sent after it
  private async sendAll(): Promise<void> {
    while (this.unsent) {
      const sent = this.mine;

      try {
        const answer = await this.routes.write(writePageDef(sent), this.revision);

        if (typeof answer === 'number') {
          this.base = sent;
          this.revision = answer;
          continue;
        }

        if (answer === 'gone') {
          this.base = sent;
          return;
        }

        const before = this.base;
        this.take(await this.routes.read());
        this.become(answer === 'changed' ? mergedPage(before, this.mine, this.base) : this.base);
      } catch {
        await this.wait(RETRY_MS);
      }
    }
  }
}
