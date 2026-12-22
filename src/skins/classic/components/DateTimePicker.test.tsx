import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ClassicDateTimePicker } from './DateTimePicker';

function mount(value = '') {
  const onChange = vi.fn<(v: string) => void>();
  render(
    <>
      <label htmlFor="start">Start</label>
      <ClassicDateTimePicker id="start" label="Start" value={value} onChange={onChange} />
      <button type="button">after</button>
    </>,
  );
  return { onChange, input: screen.getByRole<HTMLInputElement>('combobox', { name: 'Start' }), user: userEvent.setup() };
}

const day = (name: string) => screen.getByRole('button', { name });

describe('ClassicDateTimePicker', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 4, 29, 13, 5, 9));
  });
  afterEach(() => { vi.useRealTimers(); });

  it('shows a datetime-local value as legacy writes it', () => {
    expect(mount('2026-05-20T06:26').input).toHaveValue('2026-05-20 06:26:00');
  });

  it('picks a day and a time, and applies them once, on Done', async () => {
    const { user, input, onChange } = mount();
    await user.click(input);
    await user.click(day('Wednesday, May 20, 2026'));
    expect(input).toHaveValue('2026-05-20 00:00:00');
    fireEvent.change(screen.getByLabelText('Hour'), { target: { value: '6' } });
    fireEvent.change(screen.getByLabelText('Second'), { target: { value: '40' } });
    expect(onChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(onChange.mock.calls).toEqual([['2026-05-20T06:00:40']]);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it('takes typing, with or without a time, and applies it on Tab', async () => {
    const { user, input, onChange } = mount();
    await user.type(input, '2026-05-01');
    await user.tab();
    expect(onChange.mock.calls).toEqual([['2026-05-01T00:00']]);
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
  });

  it('keeps text that is not a date, marks it and does not apply it', async () => {
    const { user, input, onChange } = mount();
    await user.type(input, '2026-02-31{Enter}');
    expect(input).toHaveValue('2026-02-31');
    expect(input).toBeInvalid();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('clears the bound when the field is emptied', async () => {
    const { user, input, onChange } = mount('2026-05-20T06:26');
    await user.clear(input);
    await user.keyboard('{Escape}');
    expect(onChange.mock.calls).toEqual([['']]);
  });

  it('applies nothing when it closes unchanged', async () => {
    const { user, input, onChange } = mount('2026-05-20T06:26');
    await user.click(input);
    await user.click(screen.getByRole('button', { name: 'after' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('offers no day after today', async () => {
    const { user, input } = mount();
    await user.click(input);
    expect(day('Friday, May 29, 2026')).toBeEnabled();
    expect(day('Saturday, May 30, 2026')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('moves through the calendar with the keyboard', async () => {
    const { user, input, onChange } = mount();
    await user.click(input);
    await user.keyboard('{ArrowDown}');
    expect(day('Friday, May 29, 2026')).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowLeft}{PageUp}');
    expect(day('Tuesday, April 21, 2026')).toHaveFocus();
    await user.keyboard('{Enter}{Escape}');
    expect(onChange.mock.calls).toEqual([['2026-04-21T00:00']]);
  });

  it('fills in the present moment with Now', async () => {
    const { user, input } = mount();
    await user.click(input);
    await user.click(within(screen.getByRole('dialog', { name: 'Start' })).getByRole('button', { name: 'Now' }));
    expect(input).toHaveValue('2026-05-29 13:05:09');
  });
});
