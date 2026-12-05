import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import type { Monitor } from '@/types';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('@tanstack/react-router', () => ({ useNavigate: () => navigate }));

import { neighbourMonitorId, useWatchArrowKeys } from './useWatchArrowKeys';

const mon = (id: number) => ({ id }) as Monitor;
const LIST = [mon(1), mon(2), mon(3)];

function Harness({ id, list = LIST, enabled = true }: { id: number; list?: Monitor[]; enabled?: boolean }) {
  useWatchArrowKeys(id, list, enabled);
  return (
    <div>
      <input aria-label="field" />
      <select aria-label="pick"><option>a</option></select>
      <textarea aria-label="notes" />
    </div>
  );
}

beforeEach(() => navigate.mockReset());

const target = (id: number) => expect.objectContaining({ to: '/monitors/$monitorId', params: { monitorId: String(id) } });

describe('neighbourMonitorId', () => {
  it('steps and wraps at both ends', () => {
    expect(neighbourMonitorId(LIST, 1, 1)).toBe(2);
    expect(neighbourMonitorId(LIST, 3, 1)).toBe(1);
    expect(neighbourMonitorId(LIST, 1, -1)).toBe(3);
  });
  it('is null for a short list or a monitor not in it', () => {
    expect(neighbourMonitorId([mon(1)], 1, 1)).toBeNull();
    expect(neighbourMonitorId(LIST, 9, 1)).toBeNull();
  });
});

describe('useWatchArrowKeys', () => {
  it('moves to the next and previous monitor on ArrowRight and ArrowLeft', () => {
    render(<Harness id={1} />);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(navigate).toHaveBeenLastCalledWith(target(2));
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    expect(navigate).toHaveBeenLastCalledWith(target(3));
  });

  it('keeps cycle=true on the URL and drops the rest', () => {
    render(<Harness id={2} />);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    const { search } = navigate.mock.calls[0][0] as { search: (p: Record<string, unknown>) => unknown };
    expect(search({ cycle: true, tab: 'x' })).toEqual({ cycle: true });
    expect(search({ tab: 'x' })).toEqual({});
  });

  it('ignores keys typed into an input, a select or a textarea', () => {
    const { getByLabelText } = render(<Harness id={1} />);
    for (const label of ['field', 'pick', 'notes']) {
      fireEvent.keyDown(getByLabelText(label), { key: 'ArrowRight' });
    }
    expect(navigate).not.toHaveBeenCalled();
  });

  it('ignores modified keys, other keys and keys already handled', () => {
    render(<Harness id={1} />);
    for (const mod of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
      fireEvent.keyDown(document.body, { key: 'ArrowRight', [mod]: true });
    }
    fireEvent.keyDown(document.body, { key: 'ArrowUp' });
    const handled = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    handled.preventDefault();
    document.body.dispatchEvent(handled);
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does nothing while a modal dialog is open', () => {
    render(<Harness id={1} />);
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.appendChild(dialog);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    dialog.remove();
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does nothing when disabled or with a single monitor', () => {
    const { unmount } = render(<Harness id={1} enabled={false} />);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    unmount();
    render(<Harness id={1} list={[mon(1)]} />);
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('stops listening on unmount', () => {
    const { unmount } = render(<Harness id={1} />);
    unmount();
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(navigate).not.toHaveBeenCalled();
  });
});
