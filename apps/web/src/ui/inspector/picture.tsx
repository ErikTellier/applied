// A picture's panel (docs/specs/inspector-figma.md, item 3; the canvas's "Picture";
// docs/specs/images.md): its file's name and size in pixels with Download,
// its Layout (the ratio lock pressed by default, Original proportions beside the angle), its
// Stroke (width, and its colour once there is one), then Arrange.
import { useEffect, useState, type ReactElement } from 'react';
import { fetchImageInfo, originalUrl, type ImageInfo } from '../../board/images.js';
import { DownloadIcon } from '../icons.js';
import { useSimplified } from '../shell/mode.js';
import { IconButton, ICONS, Section } from './controls.js';
import { CropIcon } from './look-icons.js';
import { useCrop } from './restyle.js';
import { LayoutSection, EffectsSection, StrokeSection, type PanelProps } from './sections.js';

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

// A press that downloads a picture's original file
const download = (hash: string) => (): void => {
  const link = document.createElement('a');
  link.href = originalUrl(hash);
  link.download = '';
  link.click();
};

/**
 * PicturePanel
 *
 * Args:    see PanelProps
 * Returns: a picture's sections in the canvas's order; in Simplified, its file, its original
 *          proportions and its stroke
 */
export function PicturePanel({ state, edit, actions }: PanelProps): ReactElement {
  const info = useImageInfo(state.image);
  const simplified = useSimplified();
  const crop = useCrop();
  const original = actions.onOriginalProportions ?? (() => undefined);

  return (
    <>
      {state.image !== undefined && (
        <Section label="File">
          <div className="insp-row">
            <p className="insp-muted insp-file insp-grow">
              {info && `${info.name} · ${pixels(info.width)} × ${pixels(info.height)} px`}
            </p>
            {!simplified && crop && state.looks?.crop === 'yes' && (
              <IconButton label="Crop the picture" icon={<CropIcon />} press={crop} />
            )}
            <IconButton
              label="Download the image"
              icon={<DownloadIcon />}
              press={download(state.image)}
            />
          </div>
        </Section>
      )}
      {simplified && (
        <Section label="Proportions">
          <button type="button" className="insp-field insp-button-field" onClick={original}>
            <span className="insp-lead" aria-hidden="true">
              <ICONS.original />
            </span>
            Original proportions
          </button>
        </Section>
      )}
      <LayoutSection state={state} edit={edit} original={original} />
      <StrokeSection state={state} edit={edit} styles={false} />
      <EffectsSection state={state} actions={actions} />
    </>
  );
}
