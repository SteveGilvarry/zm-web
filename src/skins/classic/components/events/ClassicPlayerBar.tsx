import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { Maximize2, Pause, PictureInPicture2, Play, Volume2, VolumeX } from 'lucide-react';
import { useRateOptions } from '@/features/events/playbackOptions';
import { formatTime, type EventDetailPageState } from '@/features/events/useEventDetailPage';

const barBtn = 'p-1.5 text-white hover:bg-white/20 rounded-sm';

/**
 * The bar video.js draws over the bottom of legacy's event player: play,
 * mute and volume, the progress bar with its times, the forward rates,
 * picture-in-picture and fullscreen. It shows while the pointer or the focus
 * is on the player and whenever playback is stopped, as video.js's does. The
 * parent carries Tailwind's `group`.
 */
export function ClassicPlayerBar({ page: s }: {
  page: Pick<EventDetailPageState,
    'isPlaying' | 'isMuted' | 'volume' | 'setVolume' | 'currentTime' | 'duration' | 'handleSeek' | 'rate' | 'setRate'
    | 'handlePlayPause' | 'handleToggleMute' | 'handleToggleFullscreen' | 'togglePictureInPicture'>;
}) {
  const { t } = useTranslation();
  const rates = useRateOptions().filter((o) => o.value >= 0);
  return (
    <div
      role="group"
      aria-label={t('Video player')}
      data-testid="event-player-bar"
      className={clsx(
        'absolute inset-x-0 bottom-0 z-20 flex items-center gap-1 px-1 bg-[#2b333f]/90 text-xs text-white transition-opacity',
        s.isPlaying && 'opacity-0 group-hover:opacity-100 focus-within:opacity-100',
      )}
    >
      <button type="button" onClick={s.handlePlayPause} className={barBtn} title={s.isPlaying ? t('Pause') : t('Play')} aria-label={s.isPlaying ? t('Pause') : t('Play')}>
        {s.isPlaying ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
      </button>
      <button type="button" onClick={s.handleToggleMute} className={barBtn} title={s.isMuted ? t('Unmute') : t('Mute')} aria-label={s.isMuted ? t('Unmute') : t('Mute')}>
        {s.isMuted ? <VolumeX size={16} aria-hidden /> : <Volume2 size={16} aria-hidden />}
      </button>
      <input type="range" min={0} max={1} step={0.05} value={s.isMuted ? 0 : s.volume} onChange={(e) => s.setVolume(Number(e.target.value))} aria-label={t('Volume')} className="w-14 accent-white" />
      <span className="px-1 tabular-nums">{formatTime(s.currentTime)}</span>
      <input type="range" min={0} max={s.duration || 100} step="any" value={s.currentTime} onChange={s.handleSeek} aria-label={t('Playback position')} className="flex-1 min-w-0 accent-white" />
      <span className="px-1 tabular-nums">{formatTime(s.duration)}</span>
      <select
        aria-label={t('Playback Rate')}
        title={t('Playback Rate')}
        value={Math.max(0, s.rate)}
        onChange={(e) => s.setRate(Number(e.target.value))}
        className="bg-[#2b333f] text-white text-xs py-0.5"
      >
        {rates.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
      {s.togglePictureInPicture && (
        <button type="button" onClick={s.togglePictureInPicture} className={barBtn} title={t('Picture-in-Picture')} aria-label={t('Picture-in-Picture')}>
          <PictureInPicture2 size={16} aria-hidden />
        </button>
      )}
      <button type="button" onClick={s.handleToggleFullscreen} className={barBtn} title={t('Fullscreen')} aria-label={t('Fullscreen')}>
        <Maximize2 size={16} aria-hidden />
      </button>
    </div>
  );
}
