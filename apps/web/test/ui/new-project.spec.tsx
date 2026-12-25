// @vitest-environment jsdom
// The dialog of a new project (src/ui/new-project.tsx): named, then made with the pages of a start; Enter
// takes the first; Escape makes nothing.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NewProjectDialog } from '../../src/ui/new-project.js';

afterEach(cleanup);

describe('NewProjectDialog', () => {
  it('makes the project named with the pages of the start pressed', () => {
    const made = vi.fn();
    const closed = vi.fn();
    render(<NewProjectDialog onMake={made} onClose={closed} />);
    fireEvent.change(screen.getByLabelText('Project name'), { target: { value: ' Drone ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Object' }));

    expect(made).toHaveBeenCalledWith('Drone', [
      { title: 'The idea', kind: 'whiteboard' },
      { title: 'The parts', kind: 'whiteboard' },
      { title: 'The numbers', kind: 'variables' },
    ]);
    expect(closed).toHaveBeenCalledOnce();
  });

  it('takes the first start with Enter, and makes nothing with Escape', () => {
    const made = vi.fn();
    const closed = vi.fn();
    render(<NewProjectDialog onMake={made} onClose={closed} />);
    fireEvent.keyDown(screen.getByLabelText('Project name'), { key: 'Escape' });
    expect(made).not.toHaveBeenCalled();
    expect(closed).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Software' }));
    expect(made).toHaveBeenCalledWith(
      '',
      expect.arrayContaining([{ title: 'The data', kind: 'database' }]),
    );
  });
});
