// The icons of the bars above the screens, as the design draws them (docs/specs/one-simple-app.md, C):
// 15 px, a 1.5 px line in the text's colour.
import type { ReactElement } from 'react';

const icon = (path: string): (() => ReactElement) =>
  function Icon() {
    return (
      <svg
        aria-hidden="true"
        width={15}
        height={15}
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={path} />
      </svg>
    );
  };

export const PlayIcon = icon('M5 3.3v9.4l7.6-4.7z');
export const StopIcon = icon('M4 4h8v8H4z');
export const RestartIcon = icon('M3.2 8a4.8 4.8 0 1 0 1.5-3.5M3.2 2.6v2.6h2.6');
export const FullIcon = icon('M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10');
export const LeaveFullIcon = icon('M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5');
export const DownloadIcon = icon('M8 2.5v7.2M4.9 6.9 8 10l3.1-3.1M3 13h10');
export const MoreIcon = icon('M3 8h.7M7.65 8h.7M12.3 8h.7');
