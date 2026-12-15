// A picture's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Picture";
// docs/specs/images.md): its file's name and size in pixels (Download is in the head, index.tsx),
// its Layout (the ratio lock pressed by default, Original proportions beside the angle), its
// Stroke (width, and its colour once there is one), then Arrange.
import { useEffect, useState, type ReactElement } from 'react';
import { fetchImageInfo, type ImageInfo } from '../../board/images.js';
import { Section } from './controls.js';
import { LayoutSection, ShadowSection, StrokeSection, type PanelProps } from './sections.js';

// The pictures' names and sizes asked of the server, kept for the page's life
const infos = new Map<string, Promise<ImageInfo | undefined>>();

/**
 * useImageInfo
 *
 * Args:    hash: a picture's, undefined for none
 * Returns: its name and size in pixels, once the server answered
 */
export function useImageInfo(hash: string | undefined): ImageInfo | undefined {
  const [info, setInfo] = useState<{ hash: string; info: ImageInfo | undefined }>();

  useEffect(() => {
    if (hash === undefined) {
      return;
    }

    let current = true;
    let asked = infos.get(hash);

    if (!asked) {
      asked = fetchImageInfo(hash).catch(() => undefined);
      infos.set(hash, asked);
    }

    void asked.then((found) => {
      if (current) {
        setInfo({ hash, info: found });
      }
    });

    return () => {
      current = false;
    };
  }, [hash]);

  return info && info.hash === hash ? info.info : undefined;
}

// A count of pixels, its thousands apart: "1 200"
const pixels = (count: number): string => String(count).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/**
 * PicturePanel
 *
 * Args:    see PanelProps
 * Returns: a picture's sections in the canvas's order
 */
export function PicturePanel({ state, edit, actions }: PanelProps): ReactElement {
  const info = useImageInfo(state.image);

  return (
    <>
      {info && (
        <Section label="File">
          <p className="insp-muted insp-file">
            {info.name} · {pixels(info.width)} × {pixels(info.height)} px
          </p>
        </Section>
      )}
      <LayoutSection
        state={state}
        edit={edit}
        original={actions.onOriginalProportions ?? (() => undefined)}
      />
      <StrokeSection state={state} edit={edit} colour={state.bordered} styles={false} />
      <ShadowSection state={state} edit={edit} />
    </>
  );
}
