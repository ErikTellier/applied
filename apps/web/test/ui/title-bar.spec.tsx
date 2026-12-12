// @vitest-environment jsdom
// The title bar's update button (docs/specs/releases.md): shown in the desktop app once its update
// is downloaded, installing it when pressed; nothing otherwise.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ProjectInfo } from '../../src/api/project.js';
import { TitleBar } from '../../src/ui/title-bar.js';

afterEach(() => {
  cleanup();
});

// The title bar of a project, the desktop app's info given
function bar(desktop: ProjectInfo, onCommand = vi.fn()): typeof onCommand {
  render(<TitleBar project="Garden" save="saved" ready desktop={desktop} onCommand={onCommand} />);
  return onCommand;
}

describe('TitleBar', () => {
  it('offers the update once it is downloaded, and installs it when pressed', () => {
    const onCommand = bar({
      desktop: true,
      recent: [],
      version: '0.2.0',
      update: { state: 'ready', version: '0.2.1', notes: '- Faster' },
    });

    fireEvent.click(screen.getByRole('button', { name: 'Update 0.2.1 ready · Restart' }));
    expect(onCommand).toHaveBeenCalledWith('update');
  });

  it('shows nothing of it while the update is not ready', () => {
    bar({ desktop: true, recent: [], version: '0.2.0', update: { state: 'downloading' } });
    expect(screen.queryByRole('button', { name: /Restart/ })).toBeNull();
  });
});
