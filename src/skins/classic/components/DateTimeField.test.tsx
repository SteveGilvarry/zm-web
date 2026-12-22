import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ClassicDateTimeField } from './DateTimeField';

function mount() {
  const onChange = vi.fn();
  renderWithProviders(<ClassicDateTimeField label="Date Time >=" value="2026-08-20T06:07:08" onChange={onChange} />);
  return { onChange, box: screen.getByRole('textbox', { name: 'Date Time >=' }), user: userEvent.setup() };
}

describe('ClassicDateTimeField', () => {
  it('shows yyyy-MM-dd HH:mm:ss and takes typed text on Enter', async () => {
    const { onChange, box, user } = mount();
    expect(box).toHaveValue('2026-08-20 06:07:08');
    await user.clear(box);
    await user.type(box, '2026-08-19 5:30');
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-08-19T05:30:00');
  });

  it('goes back to the last value when the text is not a date', async () => {
    const { onChange, box, user } = mount();
    await user.clear(box);
    await user.type(box, 'yesterday');
    await user.tab();
    expect(box).toHaveValue('2026-08-20 06:07:08');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('opens the browser calendar from its button', async () => {
    const showPicker = vi.fn();
    HTMLInputElement.prototype.showPicker = showPicker;
    const { user } = mount();
    await user.click(screen.getByRole('button', { name: 'Open the calendar for Date Time >=' }));
    expect(showPicker).toHaveBeenCalled();
  });
});
