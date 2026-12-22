/**
 * Filter page behaviour both skins share, through the real router: the
 * "Tag all matches" action and Debug's match count.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent, { type UserEvent } from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { server, setupMockServer } from '@/test/msw/server';
import { UPDATE_DISK_SPACE_ROW } from './liveFixtures';

setupMockServer();

const paged = (items: unknown[]) => ({ items, total: items.length, per_page: 200, current_page: 1, last_page: 1 });
const row = (over: Record<string, unknown> = {}) => ({
  ...UPDATE_DISK_SPACE_ROW, id: 5, name: 'Deliveries', update_disk_space: 0, background: 0, filter: null,
  query_json: JSON.stringify({ terms: [{ attr: 'Cause', op: 'LIKE', val: 'Motion' }], limit: '100' }),
  ...over,
});

let saved: Record<string, unknown> | null;
let previews: unknown[];

beforeEach(() => {
  saved = null;
  previews = [];
  server.use(
    http.get('/api/v3/filters', () => HttpResponse.json(paged([row()]))),
    http.put('/api/v3/filters/5', async ({ request }) => {
      saved = await request.json() as Record<string, unknown>;
      return HttpResponse.json(row());
    }),
    http.get('/api/v3/tags', () => HttpResponse.json(paged([{ id: 3, name: 'Visitor' }, { id: 8, name: 'delivery' }]))),
    http.post('/api/v3/filters/preview', async ({ request }) => {
      previews.push(await request.json());
      return HttpResponse.json({ ...paged([]), total: 42 });
    }),
  );
});

describe.each(['classic', 'modern'] as const)('Filter page (%s)', (skin) => {
  const role = skin === 'classic' ? 'checkbox' : 'switch';
  const save = async (user: UserEvent) => {
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(saved).not.toBeNull());
  };

  it('tags all matches: the first tag by name until another is picked', async () => {
    const user = userEvent.setup();
    renderRoute('/filters?id=5', { skin });
    const tick = await screen.findByRole(role, { name: 'Tag all matches' });
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Deliveries'));
    expect(screen.queryByLabelText('Tag to add')).toBeNull();
    await user.click(tick);
    expect(screen.getByLabelText('Tag to add')).toHaveDisplayValue('delivery');
    await save(user);
    expect(saved).toMatchObject({ auto_tag: 1, auto_tag_id: 8 });

    saved = null;
    await user.selectOptions(screen.getByLabelText('Tag to add'), 'Visitor');
    await save(user);
    expect(saved).toMatchObject({ auto_tag: 1, auto_tag_id: 3 });
  });

  it('does not offer the action when there are no tags, as legacy', async () => {
    server.use(http.get('/api/v3/tags', () => HttpResponse.json(paged([]))));
    renderRoute('/filters?id=5', { skin });
    await screen.findByRole(role, { name: 'Copy all matches' });
    expect(screen.queryByRole(role, { name: 'Tag all matches' })).toBeNull();
  });

  it('Debug counts the matching events and names the Limit without applying it', async () => {
    const user = userEvent.setup();
    renderRoute('/filters?id=5', { skin });
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Deliveries'));
    expect(previews).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Debug' }));
    expect(await screen.findByText('Matching events: 42 (filter Limit 100 applies)')).toBeInTheDocument();
    expect(previews).toEqual([
      { where: { match: 'all', rules: [{ field: 'cause', op: 'like', value: '%Motion%' }] } },
    ]);
  });

  it('Debug says so when the count cannot be had', async () => {
    const user = userEvent.setup();
    server.use(http.get('/api/v3/filters', () => HttpResponse.json(paged([
      row({ query_json: JSON.stringify({ terms: [{ attr: 'DiskPercent', op: '>=', val: '95' }] }) }),
    ]))));
    renderRoute('/filters?id=5', { skin });
    await waitFor(() => expect(screen.getByLabelText('Name')).toHaveValue('Deliveries'));
    await user.click(screen.getByRole('button', { name: 'Debug' }));
    expect(await screen.findByText('Matching events: unavailable')).toBeInTheDocument();
    expect(previews).toEqual([]);
  });
});
