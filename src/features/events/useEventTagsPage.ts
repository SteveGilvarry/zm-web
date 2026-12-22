import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { deleteTag, listTags, renameTag, type Tag } from '@/api/tags';
import { apiErrorMessage } from '@/api/client';
import { usePerms } from '@/features/auth/usePerms';
import { useAuthStore } from '@/stores/auth';

/** `Tags.Name` is a varchar(64) (legacy's input has `maxlength="64"`). */
export const TAG_NAME_MAX = 64;

/** zm-api's page cap; the table has no pager, as in legacy. */
const TAGS_PAGE_SIZE = 1000;

export interface EventTagsPageState {
  isAuthenticated: boolean;
  isLoading: boolean;
  isFetching: boolean;
  error: Error | null;
  refetch: () => void;
  /** Every tag, by name. */
  tags: Tag[];
  /** Events edit: names are inputs, and Save and Delete are drawn. */
  canEdit: boolean;
  /** The name box of a row: the draft, else the saved name. */
  nameOf: (tag: Tag) => string;
  setName: (tag: Tag, name: string) => void;
  isDirty: (tag: Tag) => boolean;
  save: (tag: Tag) => void;
  /** Asks first. Only a tag on no event can go (`canDelete`). */
  remove: (tag: Tag) => void;
  canDelete: (tag: Tag) => boolean;
  pending: boolean;
}

/**
 * Legacy `?view=tags` (`views/tags.php`, `ajax/tags.php`): every tag with
 * how many events carry it, rename, and delete for the unused ones.
 * `onError` shows a refusal the way the skin does (legacy uses `alert`).
 */
export function useEventTagsPage(onError: (message: string) => void): EventTagsPageState {
  const { t } = useTranslation();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const { can } = usePerms();
  const qc = useQueryClient();
  const [drafts, setDrafts] = useState<Record<number, string>>({});

  const { data, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['tags', 'manage'],
    queryFn: () => listTags({ page: 1, page_size: TAGS_PAGE_SIZE }),
    enabled: isAuthenticated,
    refetchOnMount: 'always',
  });
  const tags = useMemo(
    () => [...(data?.items ?? [])].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })),
    [data],
  );

  const dropDraft = (id: number) => setDrafts((prev) => {
    const next = { ...prev };
    delete next[id];
    return next;
  });
  // Legacy reloads the table after every answer, a refusal included.
  const settled = (id: number) => {
    dropDraft(id);
    void qc.invalidateQueries({ queryKey: ['tags'] });
    void qc.invalidateQueries({ queryKey: ['filters', 'lookup', 'tags'] });
    // Event rows carry tag names.
    void qc.invalidateQueries({ queryKey: ['events'] });
  };

  const renameMutation = useMutation({
    mutationFn: ({ id, name }: { id: number; name: string }) => renameTag(id, name),
    onError: (e) => onError(apiErrorMessage(e)),
    onSettled: (_data, _error, { id }) => settled(id),
  });
  const deleteMutation = useMutation({
    mutationFn: (id: number) => deleteTag(id),
    onError: (e) => onError(apiErrorMessage(e)),
    onSettled: (_data, _error, id) => settled(id),
  });

  const nameOf = (tag: Tag) => drafts[tag.id] ?? tag.name;
  const canDelete = (tag: Tag) => (tag.event_count ?? 0) < 1;

  const save = (tag: Tag) => {
    const name = nameOf(tag).trim();
    // The checks legacy's `renametag` makes; the API is not asked for what
    // it would refuse.
    if (name === '') return onError(t('A tag needs a name.'));
    if (name.length > TAG_NAME_MAX) return onError(t('A tag name can have at most {{max}} characters.', { max: TAG_NAME_MAX }));
    if (tags.some((other) => other.id !== tag.id && other.name.toLowerCase() === name.toLowerCase())) {
      return onError(t('There is already a tag named {{name}}.', { name }));
    }
    renameMutation.mutate({ id: tag.id, name });
  };
  const remove = (tag: Tag) => {
    if (!canDelete(tag)) return;
    if (confirm(t('Are you sure you wish to delete this unused tag?'))) deleteMutation.mutate(tag.id);
  };

  return {
    isAuthenticated,
    isLoading,
    isFetching,
    error: (error as Error | null) ?? null,
    refetch: () => { setDrafts({}); void refetch(); },
    tags,
    canEdit: can('events', 'Edit'),
    nameOf,
    setName: (tag, name) => setDrafts((prev) => ({ ...prev, [tag.id]: name })),
    isDirty: (tag) => nameOf(tag) !== tag.name,
    save,
    remove,
    canDelete,
    pending: renameMutation.isPending || deleteMutation.isPending,
  };
}
