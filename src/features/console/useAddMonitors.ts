import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { apiErrorMessage } from '@/api/client';
import { inspectCamera, probeCameras, type CameraCandidate } from '@/api/discovery';
import { listManufacturers } from '@/api/manufacturers';
import type { MonitorCreatePayload } from '@/api/monitors-crud';
import { parseStreamUri, prefillFromProfile } from '@/features/monitors/discovery/streamUri';
import { isDeleted, type Monitor } from '@/types';
import { parseMonitorCsv } from './importCsv';

/** How long cameras get to answer the probe. */
const PROBE_MS = 4000;

/** One stream found on the network or listed in an imported file. */
export interface AddMonitorRow {
  key: string;
  name: string;
  ip: string;
  url: string;
  manufacturer: string;
  model: string;
  width: number | null;
  height: number | null;
  codec: string;
  /** The monitor already on this stream: the row offers Edit instead of Add. */
  monitor: Pick<Monitor, 'id' | 'name'> | null;
  /** What Add fills the editor with; null when the row has no stream to add. */
  prefill: Partial<MonitorCreatePayload> | null;
  /** Why a camera that answered the scan could not be read. */
  error?: string;
}

/** A row before it is matched to the monitors on the box. */
type FoundRow = Omit<AddMonitorRow, 'monitor'> & {
  /** The camera the row belongs to, and the monitor zm-api matched to it. */
  device?: string;
  deviceMonitorId?: number | null;
};

export type AddMonitorSortKey =
  | 'name' | 'ip' | 'url' | 'manufacturer' | 'model' | 'width' | 'height' | 'codec' | 'monitor';

const hostOf = (url: string) => parseStreamUri(url)?.host ?? '';
/** A stream address without the credentials it may carry, to compare two. */
const bareUrl = (url: string) => parseStreamUri(url)?.path ?? url;

interface Credentials { username: string; password: string }

/** One camera's rows: a row per media profile, or one that says why there are none. */
async function inspectRows(
  camera: Pick<CameraCandidate, 'xaddrs' | 'name' | 'hardware' | 'monitor_id'>,
  creds: Credentials,
): Promise<FoundRow[]> {
  const xaddr = camera.xaddrs[0] ?? '';
  const base = {
    ip: hostOf(xaddr), device: xaddr, deviceMonitorId: camera.monitor_id,
    url: '', manufacturer: '', width: null, height: null, codec: '', prefill: null,
  };
  const bare: FoundRow = { ...base, key: xaddr, name: camera.name ?? '', model: camera.hardware ?? '' };
  try {
    const result = await inspectCamera({ xaddr, ...creds });
    if (result.profiles.length === 0) return [bare];
    return result.profiles.map((p): FoundRow => {
      const prefill = prefillFromProfile(result, p, creds, camera.name);
      return {
        ...base,
        key: `${xaddr}#${p.token}`,
        name: prefill.name ?? '',
        url: prefill.path ?? '',
        manufacturer: result.manufacturer ?? '',
        model: result.model ?? camera.hardware ?? '',
        width: p.width ?? null,
        height: p.height ?? null,
        codec: p.encoding ?? '',
        prefill: prefill.path ? prefill : null,
        deviceMonitorId: result.monitor_id ?? camera.monitor_id,
      };
    });
  } catch (err) {
    return [{ ...bare, error: apiErrorMessage(err) }];
  }
}

/** Scan the network, or read the one camera at `ip`. */
async function findCameras(ip: string, creds: Credentials): Promise<FoundRow[]> {
  if (ip) return inspectRows({ xaddrs: [`http://${ip}/onvif/device_service`] }, creds);
  const cameras = await probeCameras(PROBE_MS);
  const rows = await Promise.all(cameras.filter((c) => c.xaddrs.length > 0).map((c) => inspectRows(c, creds)));
  return rows.flat();
}

/**
 * Put each row beside the monitor that already uses it. The stream address
 * decides. When none of a camera's streams is in use by address, zm-api's own
 * match for the camera stands, so a monitor added another way is still found.
 */
export function matchMonitors(rows: FoundRow[], monitors: Monitor[]): AddMonitorRow[] {
  const live = monitors.filter((m) => !isDeleted(m));
  const byUrl = new Map(live.flatMap((m) => (m.path ? [[bareUrl(m.path), m] as const] : [])));
  const inUse = new Set(rows.filter((r) => r.device && byUrl.has(bareUrl(r.url))).map((r) => r.device));
  return rows.map(({ device, deviceMonitorId, ...row }) => {
    const match = byUrl.get(bareUrl(row.url))
      ?? (device && !inUse.has(device) ? live.find((m) => m.id === deviceMonitorId) : undefined);
    return { ...row, monitor: match ? { id: match.id, name: match.name } : null };
  });
}

function sortValue(row: AddMonitorRow, key: AddMonitorSortKey): string {
  if (key === 'monitor') return row.monitor?.name ?? '';
  return String(row[key] ?? '');
}

export interface AddMonitorsState {
  rows: AddMonitorRow[];
  isLoading: boolean;
  /** Set when the scan itself failed. */
  error: unknown;
  manufacturers: string[];
  manufacturer: string;
  setManufacturer: (v: string) => void;
  search: string;
  setSearch: (v: string) => void;
  sortKey: AddMonitorSortKey;
  sortDir: 'asc' | 'desc';
  toggleSort: (key: AddMonitorSortKey) => void;
  /** Look again, with this address and these credentials. */
  scan: (params: { ip: string } & Credentials) => void;
  /** Show the rows of a CSV file in place of the scan's. */
  importFile: (file: File) => Promise<void>;
  /** The imported file names groups, which Add cannot fill in. */
  hasGroups: boolean;
}

/**
 * Legacy's `?view=add_monitors`: the cameras on the network, one row per
 * stream, each to add or, when a monitor has it, to edit. The scan starts
 * with the page and again whenever the address or the login changes, as
 * legacy's does.
 */
export function useAddMonitors(monitors: Monitor[]): AddMonitorsState {
  // `run` makes every scan its own request. The login stays out of the key.
  const [params, setParams] = useState({ run: 0, ip: '', username: '', password: '' });
  const [imported, setImported] = useState<{ rows: FoundRow[]; hasGroups: boolean } | null>(null);
  const [manufacturer, setManufacturer] = useState('');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<{ key: AddMonitorSortKey; dir: 'asc' | 'desc' }>({ key: 'name', dir: 'asc' });

  const scanQ = useQuery({
    queryKey: ['discovery', 'add-monitors', params.run],
    queryFn: () => findCameras(params.ip.trim(), { username: params.username, password: params.password }),
    // A scan is slow and touches every camera: only the operator repeats it.
    retry: false, staleTime: Infinity, gcTime: 0,
    refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const manufacturersQ = useQuery({
    queryKey: ['manufacturers'],
    queryFn: () => listManufacturers({ page: 1, page_size: 500 }),
    staleTime: 5 * 60_000,
  });

  const found = imported?.rows ?? scanQ.data;
  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const sign = sort.dir === 'asc' ? 1 : -1;
    return matchMonitors(found ?? [], monitors)
      .filter((r) => !manufacturer || r.manufacturer.toLowerCase() === manufacturer.toLowerCase())
      .filter((r) => !needle || [r.name, r.ip, r.url, r.manufacturer, r.model, r.codec, r.monitor?.name]
        .some((v) => v?.toLowerCase().includes(needle)))
      // `numeric` puts 192.168.1.20 before 192.168.1.100, as legacy's sorter does.
      .sort((a, b) => sign * sortValue(a, sort.key).localeCompare(sortValue(b, sort.key), undefined, { numeric: true }));
  }, [found, monitors, manufacturer, search, sort]);

  return {
    rows,
    isLoading: imported == null && scanQ.isFetching,
    error: imported == null ? scanQ.error : null,
    manufacturers: (manufacturersQ.data?.items ?? []).map((m) => m.name),
    manufacturer,
    setManufacturer,
    search,
    setSearch,
    sortKey: sort.key,
    sortDir: sort.dir,
    toggleSort: (key) => setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' })),
    scan: (next) => {
      setImported(null);
      setParams((p) => ({ run: p.run + 1, ...next }));
    },
    importFile: async (file) => {
      const list = parseMonitorCsv(await file.text());
      setImported({
        hasGroups: list.some((c) => c.group !== ''),
        rows: list.map((c, i): FoundRow => ({
          key: `csv-${i}`, name: c.name, ip: hostOf(c.url), url: c.url,
          manufacturer: '', model: '', width: null, height: null, codec: '',
          prefill: { type: 'Ffmpeg', path: c.url, name: c.name },
        })),
      });
    },
    hasGroups: imported?.hasGroups ?? false,
  };
}
