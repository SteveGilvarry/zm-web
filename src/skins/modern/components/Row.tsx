import { clsx } from 'clsx';

/** One label/value line in a rail panel; goes in a `<dl>`. */
export function Row({
  label, value, mono, truncate, tone, notes = [],
}: {
  label: string;
  value: string;
  mono?: boolean;
  truncate?: boolean;
  tone?: 'ok' | 'warn' | 'danger';
  /** The detail behind the value, on lines of its own. */
  notes?: string[];
}) {
  return (
    <div className={clsx('flex items-baseline justify-between gap-x-3', notes.length > 0 && 'flex-wrap')}>
      <dt className="text-xs text-fg-dim shrink-0">{label}</dt>
      <dd
        className={clsx(
          'text-sm text-end min-w-0',
          mono && 'font-mono tabular-nums',
          truncate && 'truncate',
          tone === 'ok' ? 'text-ok' : tone === 'warn' ? 'text-warn' : tone === 'danger' ? 'text-danger' : 'text-fg',
        )}
      >
        {value}
      </dd>
      {notes.map((note) => (
        <dd key={note} className="basis-full text-xs text-fg-muted text-end break-words">{note}</dd>
      ))}
    </div>
  );
}
