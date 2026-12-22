/** The rule rows as legacy's filter form draws them (`Filter::widget`, `filter.js`). */
import { describe, expect, it, vi } from 'vitest';
import { useState } from 'react';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderWithProviders } from '@/test/render';
import { FILTER_ATTRS, type FilterQuery, type FilterTerm } from '@/api/filters';
import type { Monitor, ZmStorage } from '@/types';
import { RuleBuilder } from './RuleBuilder';

const monitors = [{ id: 1, name: 'Front Door' }, { id: 2, name: 'Driveway' }] as Monitor[];
const storage = [{ id: 1, name: 'Default' }] as ZmStorage[];

/** A stateful host, so a second edit sees the first one's result. */
function mount(terms: FilterTerm[]) {
  const seen = vi.fn<(q: FilterQuery) => void>();
  function Host() {
    const [query, setQuery] = useState<FilterQuery>({ terms });
    return (
      <RuleBuilder
        variant="classic" query={query} monitors={monitors} storage={storage}
        onChange={(q) => { seen(q); setQuery(q); }}
      />
    );
  }
  renderWithProviders(<Host />);
  return { terms: () => seen.mock.lastCall?.[0].terms };
}

const optionTexts = (el: HTMLElement) => within(el).getAllByRole('option').map((o) => o.textContent);

describe('RuleBuilder: classic rows', () => {
  it('opens with one blank "Id equal to" row that stays out of the query', async () => {
    const user = userEvent.setup();
    const q = mount([]);
    expect(screen.getAllByTestId('filter-term')).toHaveLength(1);
    expect(screen.getByLabelText('Attribute')).toHaveValue('Id');
    expect(screen.getByLabelText('Operator')).toHaveValue('=');
    expect(screen.getByLabelText('Value')).toHaveValue('');
    expect(screen.queryByText(/No conditions yet/)).toBeNull();

    await user.type(screen.getByLabelText('Value'), '7');
    expect(q.terms()).toEqual([{ obr: '0', attr: 'Id', op: '=', val: '7', cbr: '0' }]);
    await user.clear(screen.getByLabelText('Value'));
    expect(q.terms()).toEqual([]);
  });

  it('has + and - on each row: + copies the row under it with an empty text box', async () => {
    const user = userEvent.setup();
    const q = mount([
      { attr: 'Cause', op: 'LIKE', val: 'Motion' },
      { cnj: 'or', attr: 'Frames', op: '>', val: '10' },
    ]);
    expect(screen.getAllByRole('button', { name: 'Add condition' })).toHaveLength(2);
    await user.click(screen.getAllByRole('button', { name: 'Add condition' })[0]);
    expect(q.terms()?.map((t) => [t.cnj, t.attr, t.op, t.val])).toEqual([
      [undefined, 'Cause', 'LIKE', 'Motion'], ['and', 'Cause', 'LIKE', ''], ['or', 'Frames', '>', '10'],
    ]);
    // A picker's choice is copied with the row.
    await user.selectOptions(screen.getAllByLabelText('Attribute')[1], 'Archived');
    await user.selectOptions(screen.getAllByLabelText('Value')[1], '1');
    await user.click(screen.getAllByRole('button', { name: 'Add condition' })[1]);
    expect(q.terms()?.[2]).toMatchObject({ attr: 'Archived', op: '=', val: '1' });
  });

  it('will not take the last row away', async () => {
    const user = userEvent.setup();
    mount([{ attr: 'Cause', op: '=', val: 'x' }, { cnj: 'and', attr: 'Name', op: '=', val: 'y' }]);
    await user.click(screen.getAllByRole('button', { name: 'Remove condition' })[0]);
    expect(screen.getByLabelText('Attribute')).toHaveValue('Name');
    expect(screen.getByRole('button', { name: 'Remove condition' })).toBeDisabled();
  });

  it('lists every attribute flat, in legacy order', () => {
    mount([]);
    const attr = screen.getByLabelText('Attribute');
    expect(attr.querySelectorAll('optgroup')).toHaveLength(0);
    expect(within(attr).getAllByRole('option').map((o) => (o as HTMLOptionElement).value)).toEqual([...FILTER_ATTRS]);
  });

  it('offers all 14 operators, but is / is not for a flag and equal / not equal for Tags', async () => {
    const user = userEvent.setup();
    mount([{ attr: 'StartDateTime', op: '>=', val: '-7 days' }]);
    expect(optionTexts(screen.getByLabelText('Operator'))).toEqual([
      'equal to', 'not equal to', 'greater than or equal to', 'greater than', 'less than', 'less than or equal to',
      'matches', 'does not match', 'in set', 'not in set', 'is', 'is not', 'contains', 'does not contain',
    ]);
    await user.selectOptions(screen.getByLabelText('Attribute'), 'Videoed');
    expect(optionTexts(screen.getByLabelText('Operator'))).toEqual(['is', 'is not']);
    await user.selectOptions(screen.getByLabelText('Attribute'), 'Tags');
    expect(optionTexts(screen.getByLabelText('Operator'))).toEqual(['equal to', 'not equal to']);
  });

  it('keeps the operator and a typed value when the attribute changes to another text one', async () => {
    const user = userEvent.setup();
    const q = mount([{ attr: 'Name', op: 'LIKE', val: 'Motion' }]);
    await user.selectOptions(screen.getByLabelText('Attribute'), 'Cause');
    expect(q.terms()?.[0]).toMatchObject({ attr: 'Cause', op: 'LIKE', val: 'Motion' });
    await user.selectOptions(screen.getByLabelText('Attribute'), 'Monitor');
    expect(q.terms()?.[0]).toMatchObject({ attr: 'Monitor', op: 'LIKE', val: '' });
  });

  it('takes several monitors, storage areas or servers, and free text for the rest', async () => {
    const user = userEvent.setup();
    const q = mount([{ attr: 'Monitor', op: '=', val: '' }]);
    const box = screen.getByLabelText('Value') as HTMLSelectElement;
    expect(box.multiple).toBe(true);
    expect(optionTexts(box)).toEqual(['Driveway', 'Front Door']);
    await user.selectOptions(box, ['1', '2']);
    expect(q.terms()?.[0].val.split(',').sort()).toEqual(['1', '2']);
    await user.selectOptions(screen.getByLabelText('Attribute'), 'StorageId');
    expect((screen.getByLabelText('Value') as HTMLSelectElement).multiple).toBe(true);
    await user.selectOptions(screen.getByLabelText('Attribute'), 'StartDate');
    expect(screen.getByLabelText('Value')).toHaveAttribute('type', 'text');
    await user.selectOptions(screen.getByLabelText('Attribute'), 'DiskPercent');
    expect(screen.getByLabelText('Value')).toHaveAttribute('type', 'number');
  });
});
