import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { previewFilter, type FilterQuery } from '@/api/filters';
import { useServerTimeZone } from '@/features/config/useDateTimeFormat';
import { filterToPreviewQuery } from '@/features/events/termsPreview';

/**
 * Debug's "Matching events: N" (filterdebug.php): how many events the draft's
 * conditions match right now, on monitors this operator may see. A Limit caps
 * what the filter acts on, not what matches, so it is named beside the count
 * and left out of it. Mount it only while Debug is open.
 */
export function DebugMatchCount({ query, className }: { query: FilterQuery; className?: string }) {
  const { t } = useTranslation();
  const timeZone = useServerTimeZone();
  const { data, isPending } = useQuery({
    queryKey: ['filters', 'preview', 'count', query.terms, timeZone],
    queryFn: async () => {
      const res = await filterToPreviewQuery({ terms: query.terms }, timeZone);
      // null: a condition only zmfilter.pl can evaluate.
      return res.ok ? (await previewFilter(res.ast, { page: 1, page_size: 1 })).total : null;
    },
    retry: false,
  });
  const limit = Number(query.limit ?? 0);

  return (
    <p className={className} role="status">
      {isPending
        ? t('Counting matching events…')
        : data == null
          ? t('Matching events: unavailable')
          : t('Matching events: {{total}}', { total: data })}
      {data != null && limit > 0 && ` ${t('(filter Limit {{limit}} applies)', { limit })}`}
    </p>
  );
}
