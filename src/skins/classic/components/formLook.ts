import { clsx } from 'clsx';
import type { FormLook } from '@/features/zmnext/schema/formLook';

/** Legacy `ul.form > li`: a 290px label column, its text against the inputs. */
export const classicRow = 'flex flex-wrap items-start gap-x-2.5 py-1';
export const classicRowLabel = 'w-[290px] shrink-0 pt-0.5 text-end';

/** Legacy Bootstrap-flat field recipe. */
export const classicInput = (invalid: boolean) =>
  clsx(
    'px-2 py-0.5 text-sm bg-white border rounded-sm text-zinc-900 placeholder:text-zinc-400',
    'focus:outline-none focus:border-[#337ab7] focus:ring-1 focus:ring-[#337ab7]',
    invalid ? 'border-[#d9534f]' : 'border-zinc-400',
  );

/** The same rows for a form built from a zm-next schema. */
export const classicLook: FormLook = {
  grid: 'text-sm text-zinc-900',
  row: classicRow,
  wide: classicRow,
  label: 'w-full sm:w-[290px] shrink-0 pt-0.5 sm:text-end',
  group: 'min-w-0',
  section: 'pt-3 pb-1 mb-1 text-sm text-zinc-900 font-semibold border-b border-zinc-300',
  heading: 'pt-3 pb-1 mb-1 font-semibold',
  hint: 'mt-1 text-zinc-600',
  error: 'mt-1 text-[#a94442]',
  control: (invalid) => clsx(classicInput(invalid), 'max-w-full disabled:opacity-50'),
};
