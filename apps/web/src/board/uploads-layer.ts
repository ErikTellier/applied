// What the page shows of pictures being added (docs/specs/images.md): a grey box at the
// picture's place and final size while it uploads, with a progress bar ("Uploading · 64 %"), or
// the failure with Retry; the dashed outline with "Drop n images" while files are dragged over
// the board; and a short message when a file is refused ("Only images can be added"). The boxes
// are HTML over the canvas, placed in board units like the texts' layer (html-texts.ts): a pan or
// a zoom writes the layer's transform alone. The picture's brick is only created once the server
// has the picture (its hash is the brick's), so the box stands for it until then.
import type { View, Viewport } from './camera.js';

// How long a message stays, in milliseconds
const NOTICE_MS = 3500;

/** A picture uploading: its box's progress, its failure, its end. */
export interface UploadBox {
  progress(share: number): void;
  fail(message: string, retry: () => void): void;
  remove(): void;
}

/**
 * UploadsLayer
 *
 * Usage:  add() a box for each picture uploading (onChange then asks for a frame); place() each
 *         frame while `count` > 0;
 *         dropping(n) while files are dragged over (0 when they leave); notice() a message;
 *         destroy() with the page.
 */
export class UploadsLayer {
  private readonly layer: HTMLDivElement;
  private readonly outline: HTMLDivElement;
  private readonly outlineText: HTMLSpanElement;
  private readonly message: HTMLDivElement;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  private boxes = 0;
  // The transform last written, so a still view writes nothing
  private placed = '';

  constructor(
    host: HTMLElement,
    private readonly onChange: () => void,
  ) {
    this.layer = document.createElement('div');
    this.layer.className = 'uploads-layer';
    this.layer.hidden = true;

    this.outline = document.createElement('div');
    this.outline.className = 'drop-outline';
    this.outline.hidden = true;
    this.outline.innerHTML =
      '<svg aria-hidden="true" width="26" height="26" viewBox="0 0 20 20"><rect x="2.5" y="3.5" ' +
      'width="15" height="13" rx="2"></rect><circle cx="7" cy="8" r="1.5"></circle>' +
      '<path d="M17.5 13l-4-4-8 7.5"></path></svg>';
    this.outlineText = document.createElement('span');
    this.outline.append(this.outlineText);

    this.message = document.createElement('div');
    this.message.className = 'board-notice';
    this.message.setAttribute('role', 'status');
    this.message.hidden = true;

    host.append(this.layer, this.outline, this.message);
  }

  /** The boxes shown: the renderer places the layer while there are some. */
  get count(): number {
    return this.boxes;
  }

  /**
   * add
   *
   * Args:    box: the picture's place and size on the board
   * Returns: the box's handle
   * Purpose: a grey box at the picture's place while it uploads
   */
  add(box: { x: number; y: number; width: number; height: number }): UploadBox {
    const element = document.createElement('div');
    element.className = 'upload-box';
    element.style.left = `${String(box.x)}px`;
    element.style.top = `${String(box.y)}px`;
    element.style.width = `${String(box.width)}px`;
    element.style.height = `${String(box.height)}px`;

    // The box's content keeps its screen size whatever the zoom: it is scaled back by the layer's
    // scale in place() through a CSS variable
    const inner = document.createElement('div');
    inner.className = 'upload-inner';
    const bar = document.createElement('div');
    bar.className = 'upload-bar';
    const fill = document.createElement('div');
    bar.append(fill);
    const label = document.createElement('span');
    label.textContent = 'Uploading';
    inner.append(bar, label);
    element.append(inner);
    this.layer.append(element);
    this.boxes += 1;
    this.layer.hidden = false;
    this.placed = '';
    this.onChange();
    let removed = false;

    const handle: UploadBox = {
      progress: (share) => {
        const percent = Math.round(Math.min(Math.max(share, 0), 1) * 100);
        fill.style.width = `${String(percent)}%`;
        label.textContent = `Uploading · ${String(percent)} %`;
      },
      fail: (message, retry) => {
        // Short on the box, which may be small on the screen; the server's words as its tooltip
        element.classList.add('failed');
        bar.hidden = true;
        label.textContent = 'Upload failed';
        element.title = message;
        const buttons = document.createElement('div');
        buttons.className = 'upload-buttons';
        const again = document.createElement('button');
        again.type = 'button';
        again.textContent = 'Retry';
        again.addEventListener('click', () => {
          buttons.remove();
          element.classList.remove('failed');
          element.title = '';
          bar.hidden = false;
          fill.style.width = '0%';
          label.textContent = 'Uploading';
          retry();
        });
        const dismiss = document.createElement('button');
        dismiss.type = 'button';
        dismiss.textContent = 'Remove';
        dismiss.addEventListener('click', () => {
          handle.remove();
        });
        buttons.append(again, dismiss);
        inner.append(buttons);
      },
      remove: () => {
        if (removed) {
          return;
        }

        removed = true;
        element.remove();
        this.boxes -= 1;
        this.layer.hidden = this.boxes === 0;
      },
    };

    return handle;
  }

  /**
   * place
   *
   * Args:    view, viewport: the camera
   * Purpose: the boxes kept on their place on the board; nothing written while the view stays
   */
  place(view: View, viewport: Viewport): void {
    const s = view.scale;
    const transform = `matrix(${String(s)}, 0, 0, ${String(s)}, ${String(
      viewport.width / 2 - view.centerX * s,
    )}, ${String(viewport.height / 2 - view.centerY * s)})`;

    if (transform === this.placed) {
      return;
    }

    this.placed = transform;
    this.layer.style.transform = transform;
    this.layer.style.setProperty('--upload-scale', String(1 / s));
  }

  /**
   * dropping
   *
   * Args:    count: the pictures dragged over the board (0: none, or they left)
   * Purpose: the dashed outline and "Drop n images" while files are dragged over
   */
  dropping(count: number): void {
    this.outline.hidden = count === 0;
    this.outlineText.textContent = count === 1 ? 'Drop 1 image' : `Drop ${String(count)} images`;
  }

  /**
   * notice
   *
   * Args:    text: the message
   * Purpose: a short message at the top of the board, gone after a few seconds
   */
  notice(text: string): void {
    this.message.textContent = text;
    this.message.hidden = false;
    clearTimeout(this.noticeTimer);
    this.noticeTimer = setTimeout(() => {
      this.message.hidden = true;
    }, NOTICE_MS);
  }

  destroy(): void {
    clearTimeout(this.noticeTimer);
    this.layer.remove();
    this.outline.remove();
    this.message.remove();
  }
}
