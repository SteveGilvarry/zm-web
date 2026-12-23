import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MonitorCreateInput } from '@/api/monitors-crud';
import { applyPreset } from '@/features/monitors/presets/applyPreset';
import { usePresets } from '@/features/monitors/presets/usePresets';
import { ClassicButton } from '../Button';
import { ClassicSubPage } from './ClassicSubPage';

/** Legacy `?view=monitorpreset&mid=`: Save writes the chosen preset into the monitor being edited. */
export function ClassicMonitorPreset({ onApply, onClose }: {
  onApply: (values: Partial<MonitorCreateInput>) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const { presets, isLoading, isError } = usePresets();
  const [picked, setPicked] = useState('');
  const preset = presets.find((p) => String(p.id) === picked);
  return (
    <ClassicSubPage
      title={t('Monitor Preset')}
      buttons={(
        <>
          <ClassicButton tone="primary" disabled={!preset} onClick={() => { if (preset) { onApply(applyPreset(preset)); onClose(); } }}>
            {t('Save')}
          </ClassicButton>
          <ClassicButton tone="primary" onClick={onClose}>{t('Cancel')}</ClassicButton>
        </>
      )}
    >
      <p>{t('Select an appropriate preset from the list below.')}</p>
      <p>{t('Please note that this may overwrite any values you already have configured for the current monitor.')}</p>
      <div className="flex items-center gap-2">
        <label htmlFor={id}>{t('Preset')}</label>
        <select id={id} value={picked} disabled={isLoading} onChange={(e) => setPicked(e.target.value)}
          className="px-2 py-1 bg-white border border-zinc-400 rounded-sm">
          <option value="">{isLoading ? t('Loading presets…') : t('Choose Preset')}</option>
          {presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </div>
      {isError && <p role="alert" className="text-[#a94442]">{t('Could not load monitor presets.')}</p>}
    </ClassicSubPage>
  );
}
