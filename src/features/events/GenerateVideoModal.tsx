import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Modal } from '@/components/common/Modal';
import { ApiClientError } from '@/api/client';
import {
  deleteEventVideo, generateEventVideo, getEventVideoFileUrl, getMediaJob, listEventVideos, type EventVideo,
} from '@/api/eventVideos';
import { RequirePerm } from '@/features/auth/RequirePerm';
import { useZmConfig } from '@/features/config/useZmConfig';
import { useAuthStore } from '@/stores/auth';
import type { ZmEvent } from '@/types';
import {
  isJobFinished, parseFfmpegFormats, VIDEO_MAX_WIDTHS, VIDEO_RATES, videoRateText, videoScaleText, videoSizeRequest,
  mediaSize, type MediaDialogVariant,
} from './eventMedia';
import { MediaButton, MediaStatus } from './mediaDialogParts';

export interface GenerateVideoModalProps {
  isOpen: boolean;
  onClose: () => void;
  event: ZmEvent;
  variant?: MediaDialogVariant;
  /** Poll timing, for tests. */
  pollIntervalMs?: number;
  pollTries?: number;
}

/** The route the dialog follows a job on; named in the disabled button's title when the box lacks it. */
const JOB_ROUTE = 'GET /api/v3/jobs/{id}';

/**
 * Legacy's Video view (`views/video.php` + `views/js/video.js`), opened from
 * the event page's Generate Video button: the format / frame rate / size /
 * transform / overwrite form, Generate, and the event's video files with
 * Download and Delete. Clicking a file name plays it above the form, as
 * `&showIndex=` does.
 *
 * zm-api queues a job and answers 202 with it (zm-api#187); the dialog polls
 * `/jobs/{id}` until the job is done, failed or cancelled (zm-api#191,
 * #195), and stops after `pollTries` with a message instead of spinning
 * forever. A box without the job route answers the poll with 404: Generate
 * then turns disabled with the route in its title.
 */
export function GenerateVideoModal({ isOpen, ...rest }: GenerateVideoModalProps) {
  if (!isOpen) return null;
  return <GenerateForm {...rest} />;
}

function GenerateForm({
  onClose, event, variant = 'modern', pollIntervalMs = 3000, pollTries = 40,
}: Omit<GenerateVideoModalProps, 'isOpen'>) {
  const { t } = useTranslation();
  const qc = useQueryClient();
  const token = useAuthStore((s) => s.accessToken);
  const ffmpegOn = useZmConfig('ZM_OPT_FFMPEG', true);
  const formatsRaw = useZmConfig('ZM_FFMPEG_FORMATS', 'mp4* mpg mpeg wmv asf avi mov swf 3gp**');
  const { formats, defaultFormat } = parseFfmpegFormats(formatsRaw);

  const [format, setFormat] = useState('');
  const [rate, setRate] = useState(1);
  const [sizeChoice, setSizeChoice] = useState('actual');
  const [transform, setTransform] = useState<'none' | 'greyscale'>('none');
  const [overwrite, setOverwrite] = useState(false);
  const [posting, setPosting] = useState(false);
  const [postError, setPostError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<number | null>(null);
  const [showing, setShowing] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const effectiveFormat = format || defaultFormat;

  const filesQ = useQuery({
    queryKey: ['eventVideos', event.id],
    queryFn: () => listEventVideos(event.id),
  });
  const files = filesQ.data ?? [];
  const refresh = () => qc.invalidateQueries({ queryKey: ['eventVideos', event.id] });

  // Follow the queued job. Closing the dialog unmounts the query, which stops the poll.
  const jobQ = useQuery({
    queryKey: ['mediaJob', jobId],
    queryFn: () => getMediaJob(jobId!),
    enabled: jobId != null,
    staleTime: 0,
    refetchInterval: (q) =>
      q.state.error || isJobFinished(q.state.data?.status) || q.state.dataUpdateCount >= pollTries
        ? false
        : pollIntervalMs,
  });
  const job = jobQ.data;
  const jobRouteMissing = jobQ.error instanceof ApiClientError && jobQ.error.isNotFound;
  const finished = isJobFinished(job?.status);
  // The result object does not carry the poll count; the cache entry does.
  // Reading `dataUpdatedAt` subscribes the render to every poll, including
  // ones whose job is unchanged.
  const polls = jobQ.dataUpdatedAt ? qc.getQueryState(['mediaJob', jobId])?.dataUpdateCount ?? 0 : 0;
  const timedOut = !!job && !finished && polls >= pollTries;
  const following = jobId != null && !jobQ.error && !finished && !timedOut;

  // A finished job (or one the box cannot report on) may have left a new file.
  const settled = finished || jobRouteMissing;
  useEffect(() => {
    if (settled) void qc.invalidateQueries({ queryKey: ['eventVideos', event.id] });
  }, [settled, qc, event.id]);

  const generate = async () => {
    setPosting(true);
    setPostError(null);
    setJobId(null);
    try {
      const queued = await generateEventVideo(event.id, {
        format: effectiveFormat || null,
        rate,
        ...videoSizeRequest(sizeChoice, event.width, event.height),
        transform,
        overwrite,
      });
      setJobId(queued.id);
    } catch (err) {
      setPostError(err instanceof Error ? err.message : String(err));
    } finally {
      setPosting(false);
    }
  };

  const remove = async (v: EventVideo) => {
    setDeleteError(null);
    try {
      await deleteEventVideo(event.id, v.name);
      if (showing === v.name) setShowing(null);
      await refresh();
    } catch (err) {
      setDeleteError(err instanceof Error ? err.message : String(err));
    }
  };

  const fileUrl = (name: string) => getEventVideoFileUrl(event.id, name, token);
  const th = 'text-end font-semibold pe-3 py-1 whitespace-nowrap';
  const select = 'px-2 py-1 text-sm border border-border rounded-sm bg-surface text-fg';

  return (
    <Modal isOpen onClose={onClose} title={t('Video')}>
      <div className="space-y-3 text-sm text-fg" data-testid="video-modal">
        {showing && (
          <div className="space-y-1">
            <h3 className="font-semibold">{showing}</h3>
            <video dir="ltr" controls src={fileUrl(showing)} className="w-full bg-black" />
          </div>
        )}

        <table>
          <tbody>
            <tr>
              <th scope="row" className={th}><label htmlFor="video-format">{t('Video Format')}</label></th>
              <td>
                <select id="video-format" value={effectiveFormat} onChange={(e) => setFormat(e.target.value)} className={select}>
                  {formats.map((f) => <option key={f} value={f}>{f}</option>)}
                </select>
              </td>
            </tr>
            <tr>
              <th scope="row" className={th}><label htmlFor="video-rate">{t('Frame Rate')}</label></th>
              <td>
                <select id="video-rate" value={String(rate)} onChange={(e) => setRate(Number(e.target.value))} className={select}>
                  {VIDEO_RATES.map((r) => <option key={r.value} value={String(r.value)}>{r.label}</option>)}
                </select>
              </td>
            </tr>
            <tr>
              <th scope="row" className={th}><label htmlFor="video-size">{t('Video Size')}</label></th>
              <td>
                <select id="video-size" value={sizeChoice} onChange={(e) => setSizeChoice(e.target.value)} className={select}>
                  <option value="actual">{t('Actual')}</option>
                  {VIDEO_MAX_WIDTHS.map((w) => (
                    <option key={w} value={`max${w}`}>{t('Max {{width}}px', { width: w })}</option>
                  ))}
                </select>
              </td>
            </tr>
            <tr>
              <th scope="row" className={th}><label htmlFor="video-transform">{t('Transform')}</label></th>
              <td>
                <select id="video-transform" value={transform} onChange={(e) => setTransform(e.target.value as 'none' | 'greyscale')} className={select}>
                  <option value="none">{t('None')}</option>
                  <option value="greyscale">{t('Grayscale')}</option>
                </select>
              </td>
            </tr>
            <tr>
              <th scope="row" className={th}><label htmlFor="video-overwrite">{t('Overwrite Existing')}</label></th>
              <td><input id="video-overwrite" type="checkbox" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /></td>
            </tr>
          </tbody>
        </table>

        <div className="flex flex-wrap items-center gap-2">
          <MediaButton
            variant={variant}
            primary
            onClick={() => void generate()}
            disabled={!ffmpegOn || jobRouteMissing || posting || following}
            title={
              !ffmpegOn ? t('ZM_OPT_FFMPEG is off')
                : jobRouteMissing ? t('This zm-api does not serve {{route}}, so the job cannot be followed', { route: JOB_ROUTE })
                  : t('Generate Video')
            }
          >
            {t('Generate Video')}
          </MediaButton>
          <MediaButton variant={variant} onClick={onClose} className="ms-auto">{t('Close')}</MediaButton>
        </div>

        {(posting || following) && <MediaStatus tone="busy">{t('Generating Video')}</MediaStatus>}
        {job?.status === 'done' && (
          <MediaStatus tone="ok">
            {t('Export Succeeded')}
            {job.output && (
              <> (<a href={fileUrl(job.output)} download={job.output} className="text-accent underline">{job.output}</a>)</>
            )}
          </MediaStatus>
        )}
        {(job?.status === 'failed' || job?.status === 'cancelled') && (
          <MediaStatus tone="error">{t('Export Failed')}: {job.error || (job.status === 'cancelled' ? t('Cancelled') : t('Failed'))}</MediaStatus>
        )}
        {timedOut && (
          <MediaStatus tone="error">
            {t('The job has not finished yet ({{status}}). Check the list again later.', { status: job?.status })}
          </MediaStatus>
        )}
        {jobRouteMissing && (
          <MediaStatus tone="busy">{t('Video queued. Check the list again later.')}</MediaStatus>
        )}
        {jobQ.error && !jobRouteMissing && (
          <MediaStatus tone="error">{t('Export Failed')}: {jobQ.error.message}</MediaStatus>
        )}
        {postError && <MediaStatus tone="error">{t('Export Failed')}: {postError}</MediaStatus>}

        <h3 className="font-semibold">{t('Existing Video Files')}</h3>
        {deleteError && <MediaStatus tone="error">{t('Delete failed: {{message}}', { message: deleteError })}</MediaStatus>}
        <table className="w-full text-xs border border-border-subtle" data-testid="video-files">
          <thead className="bg-surface-2 text-fg-muted">
            <tr>
              <th className="px-2 py-1 text-start">{t('Filename')}</th>
              <th className="px-2 py-1 text-end">{t('Size')}</th>
              <th className="px-2 py-1 text-start">{t('Rate')}</th>
              <th className="px-2 py-1 text-start">{t('Scale')}</th>
              <th className="px-2 py-1 text-start">{t('Action')}</th>
            </tr>
          </thead>
          <tbody>
            {filesQ.isError ? (
              <tr><td colSpan={5} className="px-2 py-1 text-danger">{t('Could not list the video files.')}</td></tr>
            ) : files.length === 0 ? (
              <tr><td colSpan={5} className="px-2 py-1">{filesQ.isLoading ? t('Loading…') : t('No Video Files Found')}</td></tr>
            ) : files.map((v) => (
              <tr key={v.name} className="border-t border-border-subtle">
                <td className="px-2 py-0.5">
                  <button type="button" onClick={() => setShowing(v.name)} className="text-accent underline text-start break-all">
                    {v.name}
                  </button>
                </td>
                <td className="px-2 py-0.5 text-end tabular-nums whitespace-nowrap">{mediaSize(variant, v.size_bytes)}</td>
                <td className="px-2 py-0.5">{videoRateText(v)}</td>
                <td className="px-2 py-0.5">{videoScaleText(v, t('Actual'))}</td>
                <td className="px-2 py-0.5 whitespace-nowrap">
                  <a href={fileUrl(v.name)} download={v.name} className="text-accent underline">{t('Download')}</a>
                  {/* The recording itself is not this dialog's to delete. */}
                  {!v.recorded && (
                    <RequirePerm feature="events" level="Edit">
                      {' / '}
                      <button type="button" onClick={() => void remove(v)} className="text-accent underline">{t('Delete')}</button>
                    </RequirePerm>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Modal>
  );
}
