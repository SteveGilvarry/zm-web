import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { ColumnMenu } from './ColumnMenu';

const columns = [{ key: 'a', label: 'Alpha' }, { key: 'b', label: 'Beta' }] as const;

describe('ColumnMenu', () => {
  // `fireEvent.click` moves no focus, as in Safari.
  it('closes on Escape while focus is still on the page', () => {
    const onToggle = vi.fn();
    render(<ColumnMenu label="Columns" columns={columns} visible={['a', 'b']} onToggle={onToggle}>Columns</ColumnMenu>);
    const trigger = screen.getByRole('button', { name: 'Columns' });
    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Beta' }));
    expect(onToggle).toHaveBeenCalledWith('b');
    expect(document.body).toHaveFocus();

    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screen.queryByRole('checkbox', { name: 'Beta' })).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('closes on a press outside and keeps the last column', () => {
    render(<ColumnMenu label="Columns" columns={columns} visible={['a']} onToggle={() => {}}>Columns</ColumnMenu>);
    fireEvent.click(screen.getByRole('button', { name: 'Columns' }));
    expect(screen.getByRole('checkbox', { name: 'Alpha' })).toBeDisabled();
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole('checkbox', { name: 'Alpha' })).toBeNull();
  });
});
