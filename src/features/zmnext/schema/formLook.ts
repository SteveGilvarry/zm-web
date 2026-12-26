import { fieldClasses, LABEL } from '@/components/common/styles';

/** How a skin lays out a {@link SettingsForm}. */
export interface FormLook {
  grid: string;
  row: string;
  /** A row that takes the full width. */
  wide: string;
  /** Settings that belong together, under a `heading`. */
  group: string;
  label: string;
  /** The title over the whole form. */
  section: string;
  heading: string;
  hint: string;
  error: string;
  control: (invalid: boolean) => string;
}

export const MODERN_LOOK: FormLook = {
  grid: 'grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4',
  row: 'min-w-0',
  wide: 'min-w-0 md:col-span-2',
  label: `${LABEL} mb-1 flex items-center gap-2`,
  group: 'min-w-0 md:col-span-2',
  section: 'text-label font-medium text-fg-muted pt-2 pb-1 mb-3 border-b border-border-subtle',
  heading: 'text-label font-medium text-fg-muted mb-3',
  hint: 'text-xs text-fg-dim mt-1 leading-relaxed',
  error: 'text-xs text-danger mt-1 leading-relaxed',
  control: (invalid) => fieldClasses('md', invalid),
};
