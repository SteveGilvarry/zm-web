import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff } from 'lucide-react';
import type { CameraCandidate } from '@/api/discovery';
import type { MonitorCreateInput } from '@/api/monitors-crud';
import { deviceServiceUrl, prefillFromProfile } from '@/features/monitors/discovery/streamUri';
import { useDiscovery } from '@/features/monitors/discovery/useDiscovery';
import { ClassicButton } from '../Button';
import { ClassicChosen } from '../Chosen';
import { ClassicSubPage } from './ClassicSubPage';

const SCAN_MS = 5000;
const input = 'px-2 py-1 text-sm bg-white border border-zinc-400 rounded-sm text-zinc-900 placeholder:text-zinc-500';

const hostOf = (c: CameraCandidate) => {
  try { return new URL(c.xaddrs[0]).hostname; } catch { return c.xaddrs[0] ?? ''; }
};

/**
 * Legacy `?view=onvifprobe&mid=`. Page one, Monitor Probe, scans as it opens
 * and takes a detected camera or a typed address with its credentials; page
 * two, Stream Probe, takes one of that camera's profiles, which Save writes
 * into the monitor being edited.
 *
 * Not here: Interface, since the probe route takes no interface and nothing
 * lists them, and the SOAP version in a camera's line, which the API does
 * not return.
 */
export function ClassicOnvifProbe({ onApply, onClose }: {
  onApply: (values: Partial<MonitorCreateInput>) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const d = useDiscovery();
  const [camera, setCamera] = useState('');
  const [address, setAddress] = useState('');
  const [badAddress, setBadAddress] = useState(false);
  const [visible, setVisible] = useState(false);
  const [token, setToken] = useState('');

  const scan = useRef(d.scan);
  const scanned = useRef(false);
  useEffect(() => {
    // Once per visit: a second probe would only repeat the first.
    if (scanned.current) return;
    scanned.current = true;
    scan.current(SCAN_MS);
  }, []);

  // By host, the numbers in an address by value (`compareCameraHosts`).
  const cameras = d.candidates
    .filter((c) => c.xaddrs[0])
    .sort((a, b) => hostOf(a).localeCompare(hostOf(b), undefined, { numeric: true }));

  const next = () => {
    // Legacy: a typed address wins over the list.
    if (address.trim()) {
      const url = deviceServiceUrl(address);
      setBadAddress(url == null);
      if (url) d.inspectAt(url);
      return;
    }
    const chosen = cameras.find((c) => c.xaddrs[0] === camera);
    if (chosen) d.inspectAt(camera, chosen);
  };

  if (d.step === 'profiles' && d.result) {
    const result = d.result;
    const profile = result.profiles.find((p) => p.token === token);
    const save = () => {
      if (!profile) return;
      const values = prefillFromProfile(result, profile, { username: d.username, password: d.password });
      // The monitor being edited keeps its name.
      delete values.name;
      onApply(values);
      onClose();
    };
    return (
      <ClassicSubPage
        title={t('Stream Probe')}
        buttons={(
          <>
            <ClassicButton tone="primary" onClick={() => { setToken(''); d.back(); }}>{t('Prev')}</ClassicButton>
            <ClassicButton tone="primary" onClick={onClose}>{t('Cancel')}</ClassicButton>
            <ClassicButton tone="primary" disabled={!profile} onClick={save}>{t('Save')}</ClassicButton>
          </>
        )}
      >
        <p>{t('The list below shows the existing stream profiles of the selected camera .')}</p>
        <p>{t('Select the desired entry from the list below.')}</p>
        <p>{t('Please note that ZoneMinder cannot configure additional profiles and that choosing a camera here may overwrite any values you already have configured for the current monitor.')}</p>
        <div className="flex items-center gap-2">
          <span aria-hidden>{t('Detected Profiles')}</span>
          <ClassicChosen
            mode="single"
            label={t('Detected Profiles')}
            value={token}
            onChange={(v) => setToken(v ?? '')}
            options={[
              { value: '', label: result.profiles.length ? t('Choose Detected Profile') : t('No Detected Profiles') },
              ...result.profiles.map((p) => ({
                value: p.token,
                label: `${p.name ?? p.token} : ${p.encoding ?? ''}${p.width && p.height ? ` (${p.width}x${p.height})` : ''}`,
              })),
            ]}
            className="min-w-[27em] text-start"
          />
        </div>
      </ClassicSubPage>
    );
  }

  const noCamera = d.isScanning ? t('Scanning…') : cameras.length ? t('Choose Detected Camera') : t('No Detected Cameras');
  return (
    <ClassicSubPage
      title={t('Monitor Probe')}
      buttons={(
        <>
          <ClassicButton tone="primary" onClick={onClose}>{t('Cancel')}</ClassicButton>
          <ClassicButton tone="primary" disabled={(!camera && !address.trim()) || d.isInspecting} onClick={next}>{t('Next')}</ClassicButton>
        </>
      )}
    >
      <p>{t('The list below shows detected ONVIF cameras and whether they are already being used or available for selection.')}</p>
      <p>{t('Select the desired entry from the list below.')}</p>
      <p>{t('Please note that not all cameras may be detected and that choosing a camera here may overwrite any values you already have configured for the current monitor.')}</p>
      <div className="flex items-center gap-2">
        <span aria-hidden>{t('Detected Cameras')}</span>
        <ClassicChosen
          mode="single"
          label={t('Detected Cameras')}
          value={camera}
          onChange={(v) => setCamera(v ?? '')}
          options={[
            { value: '', label: noCamera },
            ...cameras.map((c) => ({
              value: c.xaddrs[0],
              // Legacy only colours the ones it already has; the words say it without the colour.
              label: `${c.hardware || t('Unknown ONVIF Camera')} @ ${hostOf(c)}${c.monitor_id != null ? ` (${t('Already added')})` : ''}`,
            })),
          ]}
          className="min-w-[27em] text-start"
        />
      </div>
      {d.scanError != null && (
        <p role="alert" className="text-[#a94442]">{t('The scan failed. Check that the API server can reach the camera network.')}</p>
      )}
      <p>{t('Or connect to an ONVIF camera directly:')}</p>
      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-url`}>{t('Camera IP / URL')}</label>
        <input id={`${id}-url`} type="text" dir="ltr" value={address} aria-invalid={badAddress || undefined}
          onChange={(e) => { setAddress(e.target.value); setBadAddress(false); }}
          placeholder={t('e.g. 192.168.1.100 or http://192.168.1.100/onvif/device_service')} className={`${input} w-[40ch]`} />
      </div>
      {badAddress && <p role="alert" className="text-[#a94442]">{t('Enter an address, or an http:// or https:// URL.')}</p>}
      <p>
        {t('Optionally supply user name and password for the selected camera. Leave blank if the camera does not require authentication.')}
        <br />
        {t('If no user has been created for the camera then the user given here will be created with the given password.')}
      </p>
      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-user`}>{t('Username')}</label>
        <input id={`${id}-user`} type="text" autoComplete="off" value={d.username} onChange={(e) => d.setUsername(e.target.value)} className={input} />
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-pass`}>{t('Password')}</label>
        <input id={`${id}-pass`} type={visible ? 'text' : 'password'} autoComplete="new-password" value={d.password}
          onChange={(e) => d.setPassword(e.target.value)} className={input} />
        <button type="button" onClick={() => setVisible((v) => !v)} aria-label={visible ? t('Hide password') : t('Show password')}>
          {visible ? <EyeOff size={18} aria-hidden /> : <Eye size={18} aria-hidden />}
        </button>
      </div>
      {d.inspectError != null && (
        <p role="alert" className="text-[#a94442]">{t('The camera did not answer. Check the URL and credentials.')}</p>
      )}
    </ClassicSubPage>
  );
}
