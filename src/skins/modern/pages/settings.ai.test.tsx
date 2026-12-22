/**
 * Settings → AI (modern skin): the section tabs, the three tables, and the
 * editor writing through the same hook the classic page uses.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { renderWithProviders } from '@/test/render';
import { http, HttpResponse } from 'msw/http';
import { setupMockServer, db, server } from '@/test/msw/server';
import { makeAiModel, makeAiObjectClass } from '@/test/fixtures';
import { useAuthStore } from '@/stores/auth';
import { useToastStore } from '@/components/common/toastStore';
import type { AiSection } from '@/skins/types';

vi.mock('@tanstack/react-router', () => ({
  Link: ({ children, to, ...rest }: { children: ReactNode; to?: string; search?: unknown }) => {
    delete rest.search;
    return <a href={to ?? '#'} {...rest}>{children}</a>;
  },
  useSearch: () => ({}),
  useNavigate: () => vi.fn(),
}));
vi.mock('@/skins/AppShell', () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

setupMockServer();

const ALL_EDIT = {
  stream: 'Edit', events: 'Edit', control: 'Edit', monitors: 'Edit',
  groups: 'Edit', devices: 'Edit', snapshots: 'Edit', system: 'Edit',
};

function signIn() {
  useAuthStore.setState({
    accessToken: 'test', refreshToken: 'test', isAuthenticated: true,
    user: { iat: 0, exp: 4102444800, user: 'admin', uid: 1, perms: ALL_EDIT } as never,
  });
  useToastStore.getState().clear();
}

async function mount(section: AiSection) {
  const { default: Page } = await import('./settings.ai');
  return renderWithProviders(<Page section={section} />);
}

describe('SettingsAiPage (modern)', () => {
  it('marks the current section in the tab strip and links to the others', async () => {
    signIn();
    await mount('models');

    const nav = screen.getByRole('navigation', { name: 'AI' });
    expect(within(nav).getByRole('link', { name: 'Models' })).toHaveAttribute('aria-current', 'page');
    expect(within(nav).getByRole('link', { name: 'Datasets' })).toHaveAttribute('href', '/settings/ai/datasets');
    expect(within(nav).getByRole('link', { name: 'Object Classes' })).toHaveAttribute('href', '/settings/ai/classes');
  });

  it('lists models with their dataset and enabled state', async () => {
    signIn();
    db.aiModels = [makeAiModel({ id: 7, name: 'yolo11n', enabled: 0 })];
    await mount('models');

    const row = (await screen.findByRole('button', { name: 'yolo11n' })).closest('tr')!;
    expect(within(row).getByText('COCO')).toBeInTheDocument();
    expect(within(row).getByText('No')).toBeInTheDocument();
  });

  it('opens the editor from a row and saves the change', async () => {
    signIn();
    await mount('datasets');
    const user = userEvent.setup();

    await user.click(await screen.findByRole('button', { name: 'COCO' }));
    const dialog = await screen.findByRole('dialog');
    const version = within(dialog).getByLabelText('Version');
    await user.clear(version);
    await user.type(version, '2018');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(db.aiDatasets[0].version).toBe('2018'));
  });

  it('shows a class\'s aliases and saves an edit to them', async () => {
    signIn();
    db.aiClasses = [makeAiObjectClass({ id: 4, class_name: 'person', aliases: 'PeopleDetect,Human' })];
    const sent: unknown[] = [];
    server.use(
      http.patch('/api/v3/ai/object-classes/:id', async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json(db.aiClasses[0]);
      }),
    );
    await mount('classes');
    const user = userEvent.setup();

    expect(await screen.findByRole('cell', { name: 'PeopleDetect,Human' })).toBeInTheDocument();
    expect(screen.getAllByRole('columnheader').map((h) => h.textContent).slice(1)).toEqual(['Class Name', 'Class Index', 'Dataset', 'Description', 'Aliases']);
    await user.click(screen.getByRole('button', { name: 'person' }));
    const aliases = within(await screen.findByRole('dialog')).getByLabelText('Aliases');
    expect(aliases).toHaveValue('PeopleDetect,Human');
    await user.type(aliases, ',Pedestrian');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ class_name: 'person', aliases: 'PeopleDetect,Human,Pedestrian' });
  });
});
