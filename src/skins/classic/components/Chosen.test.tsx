/**
 * Legacy's Chosen multi-select rebuilt: a box of chips plus a search field,
 * a drop of the options under it, and ZM's clear-all button. Stateless — the
 * caller owns the selection — so every expectation is on `onChange`.
 */
import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { ClassicChosen } from './Chosen';

const options = [
  { value: 'None', label: 'None' },
  { value: 'Ondemand', label: 'On Demand' },
  { value: 'Always', label: 'Always' },
];
const onChange = vi.fn();

function mount(value: string[] = [], extra: { clearButton?: boolean } = {}) {
  return renderWithProviders(
    <ClassicChosen label="Capturing" options={options} value={value} onChange={onChange} placeholder="All" {...extra} />,
  );
}

const box = () => screen.getByRole('combobox', { name: 'Capturing' });

beforeEach(() => onChange.mockClear());

describe('ClassicChosen', () => {
  it('shows the placeholder and no drop until opened', () => {
    mount();
    expect(box()).toHaveAttribute('placeholder', 'All');
    expect(box()).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('opens on click and adds the clicked option to the selection', async () => {
    mount(['None']);
    await userEvent.click(box());
    const list = screen.getByRole('listbox', { name: 'Capturing' });
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['None', 'On Demand', 'Always']);
    expect(within(list).getByRole('option', { name: 'None' })).toHaveAttribute('aria-selected', 'true');

    await userEvent.click(within(list).getByRole('option', { name: 'Always' }));
    expect(onChange).toHaveBeenCalledWith(['None', 'Always']);
    // Chosen closes the drop after a pick.
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('clicking an already picked option does nothing, as in Chosen', async () => {
    mount(['None', 'Always']);
    await userEvent.click(box());
    await userEvent.click(screen.getByRole('option', { name: 'None' }));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('listbox')).toBeInTheDocument();
  });

  it('closes when focus leaves it by keyboard', async () => {
    renderWithProviders(
      <>
        <ClassicChosen label="Capturing" options={options} value={[]} onChange={onChange} />
        <button type="button">after</button>
      </>,
    );
    await userEvent.click(box());
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.tab();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
  });

  it('renders a chip per picked value with its own remove button, and hides the placeholder', async () => {
    mount(['Ondemand']);
    expect(box()).not.toHaveAttribute('placeholder');
    expect(screen.getByText('On Demand')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remove On Demand' }));
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('filters the drop by substring as the user types, with a no-results row', async () => {
    mount();
    await userEvent.type(box(), 'dem');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['On Demand']);
    await userEvent.type(box(), 'zz');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No results match "demzz"')).toBeInTheDocument();
  });

  it('walks the drop with the arrow keys and picks with Enter', async () => {
    mount();
    await userEvent.click(box());
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(onChange).toHaveBeenCalledWith(['Ondemand']);
  });

  it('skips picked options when walking with the keyboard', async () => {
    mount(['None']);
    await userEvent.click(box());
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith(['None', 'Ondemand']);
  });

  it('removes the last chip on Backspace in an empty search', async () => {
    mount(['None', 'Always']);
    await userEvent.click(box());
    await userEvent.keyboard('{Backspace}');
    expect(onChange).toHaveBeenCalledWith(['None']);
  });

  it('closes on Escape and on a click outside, dropping the search text', async () => {
    mount();
    await userEvent.type(box(), 'al');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(box()).toHaveValue('');

    await userEvent.type(box(), 'al');
    await userEvent.click(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(box()).toHaveValue('');
  });

  it('clears everything from the corner button, which is disabled when empty', async () => {
    mount();
    expect(screen.getByRole('button', { name: 'Clear capturing' })).toBeDisabled();
    mount(['None']);
    const clear = screen.getAllByRole('button', { name: 'Clear capturing' })[1];
    expect(clear).toBeEnabled();
    await userEvent.click(clear);
    expect(onChange).toHaveBeenCalledWith([]);
  });

  it('keeps its corner button inside its own stacking context, raised only while open', async () => {
    // The clear button sits at z-index 1011. Without a z-index on the root it
    // stacked against the page, so it showed through a modal's backdrop (z-50).
    const { container } = mount(['None'], { clearButton: true });
    const root = container.firstElementChild as HTMLElement;
    expect(root).toHaveClass('relative', 'z-0');
    await userEvent.click(box());
    // Open, the whole picker lifts so its drop covers the fields below it.
    expect(root).toHaveClass('z-[1010]');
    expect(root).not.toHaveClass('z-0');
  });

  it('can be rendered without the clear button', () => {
    mount([], { clearButton: false });
    expect(screen.queryByRole('button', { name: 'Clear capturing' })).not.toBeInTheDocument();
  });

  it('trims legacy\'s indent spaces off a chip label but keeps them in the drop', async () => {
    renderWithProviders(
      <ClassicChosen
        label="GroupId"
        options={[{ value: '1', label: 'Outside' }, { value: '2', label: '   Yard' }]}
        value={['2']}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('button', { name: 'Remove Yard' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('combobox', { name: 'GroupId' }));
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Outside', '   Yard']);
  });

  it('leaves disabled options in the list but never picks them', async () => {
    renderWithProviders(
      <ClassicChosen
        label="Level"
        options={[{ value: 'a', label: 'A', disabled: true }, { value: 'b', label: 'B' }]}
        value={[]}
        onChange={onChange}
      />,
    );
    await userEvent.click(screen.getByRole('combobox', { name: 'Level' }));
    await userEvent.click(screen.getByRole('option', { name: 'A' }));
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith(['b']);
  });
});

describe('ClassicChosen single mode', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: `Filter ${i + 1}` }));
  const single = vi.fn();
  beforeEach(() => single.mockClear());

  function mountSingle(value: string | null, extra: Record<string, unknown> = {}, opts = options) {
    return renderWithProviders(
      <ClassicChosen mode="single" label="Use Filter" options={opts} value={value} onChange={single} placeholder="Choose Filter" {...extra} />,
    );
  }
  const trigger = () => screen.getByRole('combobox', { name: 'Use Filter' });

  it('shows the chosen option, or the placeholder when nothing is chosen', () => {
    const { unmount } = mountSingle('Ondemand');
    expect(trigger()).toHaveTextContent('On Demand');
    expect(trigger()).toHaveAttribute('aria-expanded', 'false');
    unmount();
    mountSingle(null);
    expect(trigger()).toHaveTextContent('Choose Filter');
  });

  it('opens a list with the chosen option highlighted and picks a clicked one', async () => {
    mountSingle('Ondemand');
    await userEvent.click(trigger());
    const list = screen.getByRole('listbox', { name: 'Use Filter' });
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['None', 'On Demand', 'Always']);
    expect(within(list).getByRole('option', { name: 'On Demand' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(within(list).getByRole('option', { name: 'Always' }));
    expect(single).toHaveBeenCalledWith('Always');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(trigger()).toHaveFocus();
  });

  it('has no search box for ten options or fewer, as Chosen\'s disable_search_threshold', async () => {
    mountSingle(null);
    await userEvent.click(trigger());
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    // The keyboard still walks the list from the trigger.
    await userEvent.keyboard('{ArrowDown}{Enter}');
    expect(single).toHaveBeenCalledWith('Ondemand');
  });

  it('jumps to a typed match without a search box, as a native select does', async () => {
    mountSingle(null, {}, [
      { value: '', label: 'Choose Filter' },
      { value: '9001', label: 'e2e-PurgeWhenFull*' },
      { value: '9003', label: 'e2e-Recent motion' },
    ]);
    trigger().focus();
    // Part of the name, not only its start, and a space inside the typed text.
    await userEvent.keyboard('Recent m');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{Enter}');
    expect(single).toHaveBeenCalledWith('9003');
  });

  it('hears the keyboard after a click that moves no focus, as in Safari', async () => {
    mountSingle(null, {}, [{ value: '', label: 'Choose' }, { value: '3', label: 'Recent motion' }]);
    fireEvent.click(trigger());
    expect(trigger()).toHaveFocus();
    await userEvent.keyboard('Rec{Enter}');
    expect(single).toHaveBeenCalledWith('3');
  });

  it('searches by substring above ten options and picks with Enter', async () => {
    mountSingle(null, {}, many);
    await userEvent.click(trigger());
    const search = screen.getByRole('textbox', { name: 'Search use filter' });
    expect(search).toHaveFocus();
    await userEvent.type(search, '11');
    expect(screen.getAllByRole('option').map((o) => o.textContent)).toEqual(['Filter 11']);
    await userEvent.keyboard('{Enter}');
    expect(single).toHaveBeenCalledWith('11');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('shows a no-results row when the search matches nothing', async () => {
    mountSingle(null, {}, many);
    await userEvent.click(trigger());
    await userEvent.type(screen.getByRole('textbox', { name: 'Search use filter' }), 'zz');
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(screen.getByText('No results match "zz"')).toBeInTheDocument();
  });

  it('opens from the keyboard and closes on Escape without changing the value', async () => {
    mountSingle('None');
    trigger().focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('listbox')).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(single).not.toHaveBeenCalled();
    expect(trigger()).toHaveFocus();
  });

  it('does not report a change when the chosen option is picked again', async () => {
    mountSingle('None');
    await userEvent.click(trigger());
    await userEvent.click(screen.getByRole('option', { name: 'None' }));
    expect(single).not.toHaveBeenCalled();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('closes on a click outside', async () => {
    mountSingle(null, {}, many);
    await userEvent.click(trigger());
    await userEvent.click(document.body);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('clears with the × when deselect is allowed, and has no × otherwise', async () => {
    const { unmount } = mountSingle('Always');
    expect(screen.queryByRole('button', { name: 'Clear use filter' })).not.toBeInTheDocument();
    unmount();
    mountSingle('Always', { allowDeselect: true });
    await userEvent.click(screen.getByRole('button', { name: 'Clear use filter' }));
    expect(single).toHaveBeenCalledWith(null);
  });

  it('does not open when disabled', async () => {
    mountSingle(null, { disabled: true });
    expect(trigger()).toBeDisabled();
    await userEvent.click(trigger());
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('is named by a label pointing at its id', () => {
    renderWithProviders(
      <>
        <label htmlFor="pick">Pick one</label>
        <ClassicChosen mode="single" id="pick" label="Pick one" options={options} value={null} onChange={single} />
      </>,
    );
    expect(screen.getByLabelText('Pick one')).toBe(screen.getByRole('combobox', { name: 'Pick one' }));
  });
});
