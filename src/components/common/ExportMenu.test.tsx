import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ExportMenu } from './ExportMenu';

describe('ExportMenu', () => {
  it('opens a menu of legacy six formats and reports the one picked', async () => {
    const onExport = vi.fn();
    render(<ExportMenu label="Export data" onExport={onExport}>Export</ExportMenu>);
    const trigger = screen.getByRole('button', { name: 'Export data' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(trigger);
    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const items = screen.getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['JSON', 'XML', 'CSV', 'TXT', 'SQL', 'MS-Excel']);
    await userEvent.click(screen.getByRole('menuitem', { name: 'SQL' }));
    expect(onExport).toHaveBeenCalledWith('sql');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('moves focus with the arrow keys and closes on Escape back to the trigger', async () => {
    render(<ExportMenu label="Export data" onExport={() => {}}>Export</ExportMenu>);
    const trigger = screen.getByRole('button', { name: 'Export data' });
    await userEvent.click(trigger);
    expect(screen.getByRole('menuitem', { name: 'JSON' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'XML' })).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(screen.getByRole('menuitem', { name: 'MS-Excel' })).toHaveFocus();
    await userEvent.keyboard('{Home}');
    expect(screen.getByRole('menuitem', { name: 'JSON' })).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(screen.getByRole('menuitem', { name: 'MS-Excel' })).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('menuitem', { name: 'JSON' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
  });

  it('closes on an outside click', async () => {
    render(<div><span>outside</span><ExportMenu label="Export data" onExport={() => {}}>Export</ExportMenu></div>);
    await userEvent.click(screen.getByRole('button', { name: 'Export data' }));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    await userEvent.click(screen.getByText('outside'));
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('stays shut while disabled', async () => {
    render(<ExportMenu label="Export data" onExport={() => {}} disabled>Export</ExportMenu>);
    const trigger = screen.getByRole('button', { name: 'Export data' });
    expect(trigger).toBeDisabled();
    await userEvent.click(trigger);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('takes the skin classes and a start alignment', async () => {
    render(
      <ExportMenu label="Export data" onExport={() => {}} align="start" triggerClassName="trg" menuClassName="mnu" itemClassName="itm">
        Export
      </ExportMenu>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Export data' }));
    expect(screen.getByRole('button', { name: 'Export data' })).toHaveClass('trg');
    expect(screen.getByRole('menu')).toHaveClass('mnu', 'start-0');
    expect(screen.getByRole('menuitem', { name: 'CSV' })).toHaveClass('itm');
  });
});
