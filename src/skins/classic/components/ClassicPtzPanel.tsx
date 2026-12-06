import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { clsx } from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertTriangle, ArrowDown, ArrowDownLeft, ArrowDownRight, ArrowLeft, ArrowRight, ArrowUp,
  ArrowUpLeft, ArrowUpRight, CircleX,
} from 'lucide-react';
import { ptz, type PtzCapabilities, type PtzDirection } from '@/api/ptz';
import { Modal } from '@/components/common/Modal';
import { usePerms } from '@/features/auth/usePerms';
import { useControlPresets } from '@/features/ptz/useControlPresets';
import { ClassicButton } from './Button';
import { classicButtonClass } from './buttonClass';
import { classicInputClass } from './Select';

/** How long a failed command stays on screen. */
const ERROR_TTL_MS = 6_000;
/** watch.js asks for the light state again this long after a click. */
const LIGHT_RECHECK_MS = 800;
/** A press on a camera without continuous moves drives it for this long. */
const STEP_MS = 300;

/** skin.css `.ptzTextBtn` / `.ptzNumBtn`: small solid blue, upper case. */
const TEXT_BTN = classicButtonClass('primary', 'sm', 'min-w-9');
/** `.arrowBtn` / `.longArrowBtn`: the blue arrow graphics. */
const ARROW_BTN = 'flex items-center justify-center text-[#006699] hover:text-[#337ab7] select-none touch-none disabled:cursor-not-allowed';

/**
 * watch.js `controlCmd`: the speed is where the press landed inside the
 * arrow, 0 to 100 towards the way it points (`data-xtell` / `data-ytell`).
 * zm-api takes it as a percentage; a button with no size reads as half way.
 */
function tell(offset: number, size: number, sign: 1 | -1): number {
  if (!(size > 0)) return 50;
  const pct = Math.trunc((offset * 100) / size);
  const ge = sign === -1 ? 100 - pct : pct;
  return Math.min(100, Math.max(1, ge));
}

function pressPoint(e: PointerEvent<HTMLElement>) {
  const r = e.currentTarget.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height };
}

/** The camera's `on` / `off`, or null when it did not say. */
function onOff(value: string | null | undefined): boolean | null {
  const v = value?.toLowerCase();
  if (v === 'on') return true;
  if (v === 'off') return false;
  return null;
}

/** `min_file..max_file`, empty unless both are numbers and in order. */
function soundRange(min: number | null | undefined, max: number | null | undefined): number[] {
  if (min == null || max == null || !Number.isInteger(min) || !Number.isInteger(max) || min > max) return [];
  return Array.from({ length: max - min + 1 }, (_, i) => min + i);
}

/** The pad's arrows: direction, icon, and their `data-xtell` / `data-ytell`. */
const PAD: Array<{ dir: PtzDirection; label: string; x: -1 | 0 | 1; y: -1 | 0 | 1; Icon: typeof ArrowUp } | null> = [
  { dir: 'up-left', label: 'Move up-left', x: -1, y: -1, Icon: ArrowUpLeft },
  { dir: 'up', label: 'Move up', x: 0, y: -1, Icon: ArrowUp },
  { dir: 'up-right', label: 'Move up-right', x: 1, y: -1, Icon: ArrowUpRight },
  { dir: 'left', label: 'Move left', x: -1, y: 0, Icon: ArrowLeft },
  null,
  { dir: 'right', label: 'Move right', x: 1, y: 0, Icon: ArrowRight },
  { dir: 'down-left', label: 'Move down-left', x: -1, y: 1, Icon: ArrowDownLeft },
  { dir: 'down', label: 'Move down', x: 0, y: 1, Icon: ArrowDown },
  { dir: 'down-right', label: 'Move down-right', x: 1, y: 1, Icon: ArrowDownRight },
];

interface ClassicPtzPanelProps {
  monitorId: number;
  capabilities: PtzCapabilities;
}

/**
 * Legacy `ptzControls()` (skins/classic/includes/control_functions.php) as
 * the classic watch page draws it: the Focus, Zoom and Iris columns, light
 * and audio, the Pan/Tilt pad, the Control group and the presets with Home
 * and Set. Only what the control advertises is drawn. A continuous button
 * drives while held and stops on release, on leaving it and on unmount;
 * the others send one timed step.
 */
export function ClassicPtzPanel({ monitorId, capabilities: caps }: ClassicPtzPanelProps) {
  const { t } = useTranslation();
  const { can } = usePerms();
  const queryClient = useQueryClient();
  const [error, setError] = useState<{ text: string } | null>(null);
  const [setOpen, setSetOpen] = useState(false);

  useEffect(() => {
    if (!error) return;
    const id = setTimeout(() => setError(null), ERROR_TTL_MS);
    return () => clearTimeout(id);
  }, [error]);

  const run = (label: string, command: Promise<unknown>) => {
    command.catch((err: unknown) => {
      const detail = err instanceof Error && err.message ? err.message : t('command failed');
      setError({ text: t('{{command}}: {{detail}}', { command: label, detail }) });
    });
  };

  // The stop owed by the button being held, if any: sent once, on release,
  // on leaving the button, or when the panel goes away mid-press.
  const pendingStop = useRef<(() => void) | null>(null);
  const releaseHeld = () => {
    const stop = pendingStop.current;
    pendingStop.current = null;
    stop?.();
  };
  useEffect(() => () => releaseHeld(), []);
  const hold = (start: (e: PointerEvent<HTMLButtonElement>) => void, stop: (() => void) | null) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      releaseHeld();
      start(e);
      pendingStop.current = stop;
    },
    onPointerUp: releaseHeld,
    onPointerLeave: releaseHeld,
    onPointerCancel: releaseHeld,
  });

  const pt = caps.pan_tilt;
  const moveCon = pt.can_move_con;
  const stopMove = () => run(t('Stop'), ptz.stopMove(monitorId));
  const home = () => run(t('Home'), ptz.home(monitorId));
  const moveButton = (dir: PtzDirection, x: -1 | 0 | 1, y: -1 | 0 | 1) => hold((e) => {
    const p = pressPoint(e);
    const body: { pan_speed?: number; tilt_speed?: number; duration_ms?: number } = {};
    if (x) body.pan_speed = tell(p.x, p.w, x);
    if (y) body.tilt_speed = tell(p.y, p.h, y);
    if (!moveCon) body.duration_ms = STEP_MS;
    run(t('Move'), ptz.move(monitorId, dir, body));
  }, moveCon ? stopMove : null);
  const canDrive = (x: number, y: number) =>
    x && y ? pt.can_pan && pt.can_tilt && pt.can_move_diag : x ? pt.can_pan : pt.can_tilt;
  // Control.php `commands()`: the centre stops a continuous camera and sends
  // a relative or absolute one home; without either it does nothing.
  const presets = caps.presets;
  const centre = moveCon
    ? { label: t('Stop moving'), onClick: stopMove }
    : presets.has_home_preset ? { label: t('Center'), onClick: home } : null;

  // Zoom and focus speed from the press, as the arrows; iris takes none.
  const lensSpeed = (e: PointerEvent<HTMLButtonElement>, sign: 1 | -1) => {
    const p = pressPoint(e);
    return tell(p.y, p.h, sign);
  };
  const zoom = (dir: 'in' | 'out', sign: 1 | -1) => hold((e) => {
    const speed = lensSpeed(e, sign);
    run(t('Zoom'), ptz.zoom(monitorId, dir, caps.zoom.can_con ? { speed } : { speed, duration_ms: STEP_MS }));
  }, caps.zoom.can_con ? () => run(t('Stop'), ptz.stopZoom(monitorId)) : null);
  const focus = (dir: 'near' | 'far', sign: 1 | -1) => hold((e) => {
    const speed = lensSpeed(e, sign);
    run(t('Focus'), ptz.focus(monitorId, dir, caps.focus.can_con ? { speed } : { speed, duration_ms: STEP_MS }));
  }, caps.focus.can_con ? () => run(t('Stop'), ptz.stopFocus(monitorId)) : null);
  const iris = (dir: 'open' | 'close') => hold(() => {
    run(t('Iris'), ptz.iris(monitorId, dir));
  }, caps.iris.can_con ? () => run(t('Stop'), ptz.stopIris(monitorId)) : null);

  // controlLight / controlIndicatorLight: the camera's state, asked again
  // 800 ms after a click.
  const light = caps.light;
  const hasLight = !!light && (light.can_light || light.can_indicator_light);
  const lightQ = useQuery({
    queryKey: ['ptz', 'light', monitorId],
    queryFn: () => ptz.getLightStatus(monitorId),
    enabled: hasLight,
    retry: false,
  });
  const lightOn = onOff(lightQ.data?.light);
  const indicatorOn = onOff(lightQ.data?.indicator_light);
  const { refetch: refetchLight } = lightQ;
  const recheck = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (recheck.current) clearTimeout(recheck.current); }, []);
  const toggleLight = (kind: 'light' | 'indicator') => {
    if (kind === 'light') run(t('Light'), ptz.light(monitorId, lightOn ? 'off' : 'on'));
    else run(t('Indicator'), ptz.indicatorLight(monitorId, indicatorOn ? 'off' : 'on'));
    if (recheck.current) clearTimeout(recheck.current);
    recheck.current = setTimeout(() => { void refetchLight(); }, LIGHT_RECHECK_MS);
  };

  const audio = caps.audio;
  const canPlay = !!audio?.can_play;
  const canVolume = !!audio?.can_volume;
  const sounds = canPlay ? soundRange(audio?.min_file, audio?.max_file) : [];

  const power = caps.power;
  const hasPower = power.can_wake || power.can_sleep || power.can_reset || power.can_reboot;
  const slots = presets.has_presets ? Math.max(0, presets.num_presets ?? 0) : 0;
  const labels = useControlPresets(monitorId, slots > 0);
  // controlPresets: `canEdit('Monitors') && CanSetPresets()`.
  const canSet = presets.can_set_presets && can('monitors', 'Edit');

  return (
    <div className="flex flex-col items-center gap-2 text-sm text-zinc-800" data-testid="classic-ptz">
      {error && (
        <div role="alert" className="w-full flex items-center gap-2 px-2 py-1 rounded-sm border border-red-300 bg-red-50 text-red-700 text-xs">
          <AlertTriangle size={12} className="shrink-0" aria-hidden />
          <span className="truncate">{error.text}</span>
        </div>
      )}

      {(caps.focus.can || caps.zoom.can || caps.iris.can) && (
        <div className="flex justify-center gap-2" dir="ltr">
          {caps.focus.can && (
            <LensColumn
              top={t('Near')} name={t('Focus')} bottom={t('Far')}
              topProps={focus('near', -1)} bottomProps={focus('far', 1)}
              onCentre={caps.focus.can_con ? () => run(t('Stop'), ptz.stopFocus(monitorId)) : undefined}
            >
              {caps.focus.can_auto && (
                <button type="button" className={TEXT_BTN} aria-label={t('Auto focus')} onClick={() => run(t('Auto focus'), ptz.focus(monitorId, 'auto'))}>
                  {t('Auto')}
                </button>
              )}
            </LensColumn>
          )}
          {caps.zoom.can && (
            <LensColumn
              top={t('Tele')} name={t('Zoom')} bottom={t('Wide')}
              topProps={zoom('in', -1)} bottomProps={zoom('out', 1)}
              onCentre={caps.zoom.can_con ? () => run(t('Stop'), ptz.stopZoom(monitorId)) : undefined}
            />
          )}
          {caps.iris.can && (
            <LensColumn
              top={t('Open')} name={t('Iris')} bottom={t('Close')}
              topProps={iris('open')} bottomProps={iris('close')}
              onCentre={caps.iris.can_con ? () => run(t('Stop'), ptz.stopIris(monitorId)) : undefined}
            >
              {caps.iris.can_auto && (
                <button type="button" className={TEXT_BTN} aria-label={t('Auto iris')} onClick={() => run(t('Auto iris'), ptz.iris(monitorId, 'auto'))}>
                  {t('Auto')}
                </button>
              )}
            </LensColumn>
          )}
        </div>
      )}

      {light && hasLight && (
        <div className="flex gap-1">
          {light.can_light && (
            <button type="button" className={clsx(TEXT_BTN, lightOn && 'bg-[#286090]!')} aria-pressed={lightOn === true} onClick={() => toggleLight('light')}>
              {t('Light')}
            </button>
          )}
          {light.can_indicator_light && (
            <button type="button" className={clsx(TEXT_BTN, indicatorOn && 'bg-[#286090]!')} aria-pressed={indicatorOn === true} onClick={() => toggleLight('indicator')}>
              {t('Indicator')}
            </button>
          )}
        </div>
      )}

      {(canPlay || canVolume) && (
        <div className="flex flex-col items-center gap-1">
          {sounds.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1" role="group" aria-label={t('Sounds')}>
              {sounds.map((n) => (
                <button key={n} type="button" className={TEXT_BTN} aria-label={t('Play sound {{n}}', { n })} onClick={() => run(t('Play sound {{n}}', { n }), ptz.playAudio(monitorId, n))}>
                  {n}
                </button>
              ))}
            </div>
          )}
          {canPlay && (
            <button type="button" className={TEXT_BTN} onClick={() => run(t('Stop Audio'), ptz.stopAudio(monitorId))}>{t('Stop Audio')}</button>
          )}
          {canVolume && (
            <div className="flex items-center gap-1" dir="ltr">
              <button type="button" className={TEXT_BTN} aria-label={t('Volume down')} onClick={() => run(t('Volume down'), ptz.audioVolume(monitorId, 'down'))}>-</button>
              <span>{t('Volume')}</span>
              <button type="button" className={TEXT_BTN} aria-label={t('Volume up')} onClick={() => run(t('Volume up'), ptz.audioVolume(monitorId, 'up'))}>+</button>
            </div>
          )}
        </div>
      )}

      {/* controlPanTilt: the label, then a 3 x 3 pad in a thin blue box. */}
      {pt.can_move && (
        <div className="flex flex-col items-center">
          <span id={`ptz-pantilt-${monitorId}`}>{t('Pan/Tilt')}</span>
          <div
            role="group"
            aria-labelledby={`ptz-pantilt-${monitorId}`}
            dir="ltr"
            className="grid grid-cols-3 gap-0 border border-[#006699] p-px"
          >
            {PAD.map((cell) => {
              if (!cell) {
                return centre ? (
                  <button key="centre" type="button" aria-label={centre.label} title={centre.label} onClick={centre.onClick} className={clsx(ARROW_BTN, 'size-8')}>
                    <CircleX size={26} aria-hidden />
                  </button>
                ) : (
                  <span key="centre" className="size-8" aria-hidden />
                );
              }
              const ok = canDrive(cell.x, cell.y);
              return (
                <button
                  key={cell.dir}
                  type="button"
                  aria-label={t(cell.label)}
                  disabled={!ok}
                  className={clsx(ARROW_BTN, 'size-8', !ok && 'invisible')}
                  {...moveButton(cell.dir, cell.x, cell.y)}
                >
                  <cell.Icon size={26} strokeWidth={3} aria-hidden />
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* controlPower, headed "Control" as legacy heads it. */}
      {hasPower && (
        <div className="flex flex-col items-center gap-1">
          <span id={`ptz-control-${monitorId}`}>{t('Control')}</span>
          <div className="flex gap-1" role="group" aria-labelledby={`ptz-control-${monitorId}`}>
            {power.can_wake && <button type="button" className={TEXT_BTN} onClick={() => run(t('Wake'), ptz.power(monitorId, 'wake'))}>{t('Wake')}</button>}
            {power.can_sleep && <button type="button" className={TEXT_BTN} onClick={() => run(t('Sleep'), ptz.power(monitorId, 'sleep'))}>{t('Sleep')}</button>}
            {power.can_reset && <button type="button" className={TEXT_BTN} onClick={() => run(t('Reset'), ptz.power(monitorId, 'reset'))}>{t('Reset')}</button>}
            {power.can_reboot && <button type="button" className={TEXT_BTN} onClick={() => run(t('Reboot'), ptz.power(monitorId, 'reboot'))}>{t('Reboot')}</button>}
          </div>
        </div>
      )}

      {/* controlPresets: numbered buttons (label as tooltip), then Home and Set. */}
      {presets.has_presets && (
        <div className="flex flex-col items-center gap-1">
          {slots > 0 && (
            <div className="grid grid-cols-4 gap-1">
              {Array.from({ length: slots }, (_, i) => i + 1).map((n) => (
                <button key={n} type="button" className={TEXT_BTN} title={labels[n] ?? ''} onClick={() => run(t('Preset {{n}}', { n }), ptz.gotoPreset(monitorId, n))}>
                  {n}
                </button>
              ))}
            </div>
          )}
          {(presets.has_home_preset || canSet) && (
            <div className="flex gap-1">
              {presets.has_home_preset && <button type="button" className={TEXT_BTN} onClick={home}>{t('Home')}</button>}
              {canSet && <button type="button" className={TEXT_BTN} onClick={() => setSetOpen(true)}>{t('Set')}</button>}
            </div>
          )}
        </div>
      )}

      {setOpen && (
        <SetPresetModal
          slots={slots}
          labels={labels}
          onClose={() => setSetOpen(false)}
          onSave={(slot, label) => {
            run(t('Set'), ptz.setPreset(monitorId, slot, label || undefined).then(() => {
              void queryClient.invalidateQueries({ queryKey: ['controlPresets', monitorId] });
            }));
            setSetOpen(false);
          }}
        />
      )}
    </div>
  );
}

type HoldProps = {
  onPointerDown: (e: PointerEvent<HTMLButtonElement>) => void;
  onPointerUp: () => void;
  onPointerLeave: () => void;
  onPointerCancel: () => void;
};

/** controlFocus / controlZoom / controlIris: label, arrow, centre, arrow, label. */
function LensColumn({ top, name, bottom, topProps, bottomProps, onCentre, children }: {
  top: string;
  name: string;
  bottom: string;
  topProps: HoldProps;
  bottomProps: HoldProps;
  /** Sends the axis's stop; a lens without continuous moves has none. */
  onCentre?: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center gap-0.5 w-[70px]">
      <span aria-hidden>{top}</span>
      <button type="button" aria-label={top} className={clsx(ARROW_BTN, 'w-8 h-12')} {...topProps}>
        <ArrowUp size={30} strokeWidth={3.5} aria-hidden />
      </button>
      <button type="button" className={TEXT_BTN} onClick={onCentre}>{name}</button>
      <button type="button" aria-label={bottom} className={clsx(ARROW_BTN, 'w-8 h-12')} {...bottomProps}>
        <ArrowDown size={30} strokeWidth={3.5} aria-hidden />
      </button>
      <span aria-hidden>{bottom}</span>
      {children}
    </div>
  );
}

/** ajax/modals/controlpreset.php: a slot, New Label, Save and Cancel. */
function SetPresetModal({ slots, labels, onClose, onSave }: {
  slots: number;
  labels: Record<number, string>;
  onClose: () => void;
  onSave: (slot: number, label: string) => void;
}) {
  const { t } = useTranslation();
  const [slot, setSlot] = useState(1);
  // watch.js `updatePresetLabels`: the field shows the chosen slot's label.
  const [label, setLabel] = useState(labels[1] ?? '');
  return (
    <Modal isOpen onClose={onClose} title={t('Set Preset')}>
      <form
        onSubmit={(e) => { e.preventDefault(); onSave(slot, label); }}
        className="space-y-3 text-sm"
      >
        <select
          aria-label={t('Preset')}
          value={slot}
          onChange={(e) => {
            const n = Number(e.target.value);
            setSlot(n);
            setLabel(labels[n] ?? '');
          }}
          className={classicInputClass}
        >
          {Array.from({ length: slots }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {labels[n] ? t('Preset {{n}} ({{label}})', { n, label: labels[n] }) : t('Preset {{n}}', { n })}
            </option>
          ))}
        </select>
        <p className="flex items-center gap-2">
          <label htmlFor="ptz-new-label">{t('New Label')}</label>
          <input id="ptz-new-label" type="text" value={label} onChange={(e) => setLabel(e.target.value)} className={classicInputClass} />
        </p>
        <div className="flex justify-end gap-2">
          <ClassicButton type="submit" tone="primary">{t('Save')}</ClassicButton>
          <ClassicButton onClick={onClose}>{t('Cancel')}</ClassicButton>
        </div>
      </form>
    </Modal>
  );
}
