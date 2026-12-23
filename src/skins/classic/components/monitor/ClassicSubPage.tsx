import { useEffect, useRef, type ReactNode } from 'react';
import { ClassicPage } from '../Page';

/**
 * A legacy pick-something page (`monitorpreset.php`, `onvifprobe.php`): a
 * centred heading, text and rows, with the buttons at the right-hand end.
 * It replaces the page the operator was on, so the heading takes focus.
 */
export function ClassicSubPage({ title, buttons, children }: { title: string; buttons: ReactNode; children: ReactNode }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [title]);
  return (
    <ClassicPage>
      <h2 ref={heading} tabIndex={-1} className="text-center text-base font-bold focus:outline-none">{title}</h2>
      <div className="mt-3 flex flex-col items-center gap-4 text-center text-sm">{children}</div>
      <div className="mt-6 flex justify-end gap-2">{buttons}</div>
    </ClassicPage>
  );
}
