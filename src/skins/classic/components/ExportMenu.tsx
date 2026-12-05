import type { ReactNode } from 'react';
import { ChevronDown, Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { ExportMenu } from '@/components/common/ExportMenu';
import type { ExportFormat } from '@/lib/tableExport';
import { classicButtonClass, type ClassicButtonTone } from './buttonClass';
import { classicMenuItemClass } from './Dropdown';

interface ClassicExportMenuProps {
  onExport: (format: ExportFormat) => void;
  disabled?: boolean;
  tone?: ClassicButtonTone;
  /** Visible text beside the icon; legacy's toolbars show the icon only. */
  children?: ReactNode;
}

/**
 * bootstrap-table's Export button in the legacy look: a download icon and a
 * caret opening JSON, XML, CSV, TXT, SQL and MS-Excel.
 */
export function ClassicExportMenu({ onExport, disabled, tone = 'primary', children }: ClassicExportMenuProps) {
  const { t } = useTranslation();
  return (
    <ExportMenu
      label={t('Export data')}
      onExport={onExport}
      disabled={disabled}
      triggerClassName={classicButtonClass(tone, 'md', 'h-8')}
      menuClassName="min-w-32 bg-white border border-zinc-300 rounded-sm shadow-md py-1 text-sm"
      itemClassName={`${classicMenuItemClass} focus:bg-zinc-100 focus:outline-none`}
    >
      <Download size={14} aria-hidden />
      {children}
      <ChevronDown size={12} aria-hidden />
    </ExportMenu>
  );
}
