import type { ComponentProps } from 'react';
import { ChevronDown, Columns3 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ColumnMenu } from '@/components/common/ColumnMenu';
import { classicButtonClass } from './buttonClass';

/** bootstrap-table's Columns button in the legacy look, beside `ClassicExportMenu`. */
export function ClassicColumnMenu<K extends string>(
  props: Pick<ComponentProps<typeof ColumnMenu<K>>, 'columns' | 'visible' | 'onToggle'>,
) {
  const { t } = useTranslation();
  return (
    <ColumnMenu
      {...props}
      label={t('Columns')}
      triggerClassName={classicButtonClass('primary', 'md', 'h-8')}
      menuClassName="min-w-40 bg-white border border-zinc-300 rounded-sm shadow-md py-1 text-sm text-zinc-800"
      itemClassName="flex items-center gap-2 px-3 py-1.5 cursor-pointer hover:bg-zinc-100"
    >
      <Columns3 size={14} aria-hidden />
      <ChevronDown size={12} aria-hidden />
    </ColumnMenu>
  );
}
