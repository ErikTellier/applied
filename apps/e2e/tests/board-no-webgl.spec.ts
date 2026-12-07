// A browser without WebGL 2 (criterion 8 of docs/specs/engine-optimisation.md): the page has no
// probe of its own, and PixiJS falls back on WebGL 1, so the engine refuses that context and the
// page says why rather than drawing nothing.
import { expect, test } from '@playwright/test';

test('says the browser cannot show the board when it gives no WebGL 2 context', async ({
  page,
}) => {
  await page.addInitScript(() => {
    // Called again below with the canvas as `this`
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const getContext = HTMLCanvasElement.prototype.getContext;

    // @ts-expect-error -- getContext's overloads cannot be restated; the page sees no WebGL 2
    HTMLCanvasElement.prototype.getContext = function (
      this: HTMLCanvasElement,
      kind: string,
      options?: unknown,
    ) {
      return kind === 'webgl2' ? null : getContext.call(this, kind, options);
    };
  });

  await page.goto('/');

  await expect(page.getByText('Ce navigateur ne peut pas afficher le tableau')).toBeVisible();
});
