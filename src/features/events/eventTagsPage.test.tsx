/**
 * Manage Tags (`/events/tags`, legacy `?view=tags`) in both skins, through
 * the real router: counts, rename with legacy's refusals, delete unused.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http';
import { renderRoute } from '@/test/renderRoute';
import { server, setupMockServer } from '@/test/msw/server';
import type { Tag } from '@/api/tags';
import { useToastStore } from '@/components/common/toastStore';

setupMockServer();

let tags: Tag[];
let calls: string[];

beforeEach(() => {
  tags = [
    { id: 2, name: 'dog', event_count: 0 },
    { id: 1, name: 'Car', event_count: 3 },
  ];
  calls = [];
  server.use(
    http.get('/api/v3/tags', () => HttpResponse.json({
      items: tags, total: tags.length, per_page: 1000, current_page: 1, last_page: 1,
    })),
    http.patch('/api/v3/tags/:id', async ({ params, request }) => {
      const body = await request.json() as { name: string };
      calls.push(`PATCH ${String(params.id)} ${JSON.stringify(body)}`);
      tags = tags.map((t) => (t.id === Number(params.id) ? { ...t, ...body } : t));
      return HttpResponse.json(tags[0]);
    }),
    http.delete('/api/v3/tags/:id', ({ params }) => {
      calls.push(`DELETE ${String(params.id)}`);
      tags = tags.filter((t) => t.id !== Number(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  useToastStore.getState().clear();
});

const rowOf = async (name: string) => {
  const box = await screen.findByRole('textbox', { name: `Name of tag ${name}` });
  return within(box.closest('tr') as HTMLElement);
};

describe.each(['classic', 'modern'] as const)('Manage Tags (%s)', (skin) => {
  it('lists tags by name, links a count to its events, and deletes only unused tags', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValue(true);
    const user = userEvent.setup();
    renderRoute('/events/tags', { skin });
    const car = await rowOf('Car');
    expect(screen.getAllByRole('textbox', { name: /^Name of tag/ }).map((el) => (el as HTMLInputElement).value))
      .toEqual(['Car', 'dog']);
    expect(car.getByRole('link', { name: '3 events tagged Car' })).toHaveAttribute('href', '/events?tag=1');
    expect(car.queryByRole('button', { name: 'Delete tag Car' })).toBeNull();

    const dog = await rowOf('dog');
    expect(dog.queryByRole('link')).toBeNull();
    await user.click(dog.getByRole('button', { name: 'Delete tag dog' }));
    expect(confirm).toHaveBeenLastCalledWith('Are you sure you wish to delete this unused tag?');
    expect(calls).toEqual([]);
    await user.click(dog.getByRole('button', { name: 'Delete tag dog' }));
    await waitFor(() => expect(screen.queryByRole('textbox', { name: 'Name of tag dog' })).toBeNull());
    expect(calls).toEqual(['DELETE 2']);
  });

  it('renames a tag, and refuses a name another tag has in any case', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    const user = userEvent.setup();
    renderRoute('/events/tags', { skin });
    const dog = await rowOf('dog');
    const box = screen.getByRole('textbox', { name: 'Name of tag dog' });
    await user.clear(box);
    await user.type(box, 'CAR');
    await user.click(dog.getByRole('button', { name: 'Save tag dog' }));
    const refusal = 'There is already a tag named CAR.';
    if (skin === 'classic') expect(alert).toHaveBeenCalledWith(refusal);
    else expect(useToastStore.getState().toasts.map((t) => t.message)).toContain(refusal);
    expect(calls).toEqual([]);

    await user.clear(box);
    await user.type(box, 'puppy');
    await user.click(dog.getByRole('button', { name: 'Save tag dog' }));
    expect(await screen.findByRole('textbox', { name: 'Name of tag puppy' })).toHaveValue('puppy');
    expect(calls).toEqual(['PATCH 2 {"name":"puppy"}']);
  });

  it('is read-only without Events edit', async () => {
    renderRoute('/events/tags', { skin, perms: { events: 'View' } });
    expect(await screen.findByRole('cell', { name: 'dog' })).toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /^Name of tag/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^(Save|Delete) tag/ })).toBeNull();
  });
});
