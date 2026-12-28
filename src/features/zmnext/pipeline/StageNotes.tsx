import { useTranslation } from 'react-i18next';
import type { Note } from './notes';
import { obstacleText } from './obstacleText';
import type { Placed } from './stages';
import type { PipelineEditorState } from './usePipelineEditor';

/** Why a stage that runs may still do nothing. */
export function StageNotes({ page, placed, disabled }: { page: PipelineEditorState; placed: Placed; disabled: boolean }) {
  const { t } = useTranslation();
  const { decoder } = placed;

  const text = (note: Note) => {
    switch (note.kind) {
      case 'size':
      case 'model':
        return obstacleText(note.kind, t);
      case 'missing':
        return note.add.length > 0
          ? t('Nothing here gives it anything to work on. Add one of: {{stages}}.', { stages: note.add.map((s) => t(s)).join(', ') })
          : t('Nothing here gives it anything to work on.');
      case 'unsent':
        return t('Nobody receives what it finds. Add MQTT or Webhook to send it somewhere.');
      case 'noRules':
        return t('It has no rules yet, so it does nothing.');
      case 'rule':
        if (note.needs === 'pose') return t('Rule {{name}} never triggers: falls are seen by the Body pose stage, and there is none.', { name: note.name });
        if (note.needs === 'track') return t('Rule {{name}} never triggers: it follows objects from the Tracker stage, and there is none.', { name: note.name });
        return note.needs === 'area'
          ? t('Rule {{name}} never triggers: it needs an area with at least three corners, each written x,y.', { name: note.name })
          : t('Rule {{name}} never triggers: it needs a line, from one point to another, each written x,y.', { name: note.name });
      case 'clientName':
        return t('Give it a client name that nothing else uses, under Advanced. Two with the same name keep disconnecting each other.');
      case 'noStream':
        return t('It gets no video: it reads the secondary stream, and this monitor has none.');
      case 'format':
        return (
          <>
            {t("It can't read {{format}} pictures.", { format: note.has })}{' '}
            {note.better && decoder ? (
              <button
                type="button"
                disabled={disabled}
                className="text-accent underline disabled:opacity-50"
                onClick={() => page.setSettings(decoder.key, { ...decoder.cfg, output_format: note.better })}
              >
                {t('Decode to {{format}}', { format: note.better })}
              </button>
            ) : t('Give it a Decode video stage of its own.')}
          </>
        );
    }
  };

  const notes = page.notes[placed.stage.key] ?? [];
  if (notes.length === 0) return null;
  return (
    <div className="text-sm text-warn space-y-1 mb-4">
      {notes.map((note, i) => <p key={i}>{text(note)}</p>)}
    </div>
  );
}
