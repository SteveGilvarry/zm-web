/**
 * Contract test: the hand-written API layer against the OpenAPI snapshot.
 *
 * What it catches (all real bugs that shipped before it existed):
 *  - a wrapper calling a method+path the backend does not serve
 *    (storage PUT on a PATCH-only route → 405, swallowed)
 *  - a monitor-editor field bound to a key the backend ignores
 *    (`use_onvif`, `janus_use_rtsp_restream` — value snapped back on save)
 *  - a select option outside the request enum (`ROTATE_0` vs `Rotate0`)
 *  - a create-defaults blob missing a required key or carrying an unknown one
 *
 * Every exported wrapper in `src/api/*.ts` must have an entry in `CALLS`
 * below: a representative invocation whose requests are recorded by an MSW
 * catch-all and matched against `paths`, a `url` builder whose result is
 * matched as a GET, or `pure` for helpers that never touch the network.
 * Adding a wrapper without an entry fails the test on purpose.
 *
 * Refresh the snapshot from `<backend>/api-docs/openapi.json` when the
 * backend changes; see legacy-requirements/review-2026-08-21/.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it, beforeAll, afterAll } from 'vitest';
import { http, HttpResponse } from 'msw/http';
import { setupServer } from 'msw/node';
import { useAuthStore } from '@/stores/auth';
import { TABS, columnFields } from '@/features/monitors/editor/fields';
import { CLASSIC_TABS } from '@/features/monitors/editor/classicFields';
import { MONITOR_CREATE_DEFAULTS } from './monitors-crud';
import { LEGACY_NEW_MONITOR } from '@/features/monitors/editor/newMonitor';
import { MONITOR_ENUMS } from './monitors';

/* ------------------------------------------------------------------------ */
/*  Spec                                                                    */
/* ------------------------------------------------------------------------ */

const SPEC_PATH = resolvePath(__dirname, '../test/openapi/openapi.json');

type Schema = {
  $ref?: string;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  type?: string | string[];
  enum?: unknown[];
  minimum?: number;
  properties?: Record<string, Schema>;
  required?: string[];
};
interface Spec {
  paths: Record<string, Record<string, unknown>>;
  components: { schemas: Record<string, Schema> };
}

const spec: Spec = JSON.parse(readFileSync(SPEC_PATH, 'utf8'));
const schemas = spec.components.schemas;

/** `/api/v3/monitors/{id}/alarm` → regex matching one concrete path. */
const routes = Object.entries(spec.paths).map(([template, ops]) => ({
  template,
  methods: Object.keys(ops).filter((k) => k !== 'parameters').map((m) => m.toUpperCase()),
  re: new RegExp('^' + template.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\\\{[^}]+\\\}/g, '[^/]+') + '$'),
}));

function routeFor(method: string, pathname: string): string | null {
  const hit = routes.find((r) => r.re.test(pathname) && r.methods.includes(method));
  return hit ? `${method} ${hit.template}` : null;
}

/**
 * The operation a request is served by when several templates match: the one
 * with the fewest `{params}`, so `/monitors/summary` beats `/monitors/{id}`.
 */
function operationFor(method: string, pathname: string): string | null {
  const hits = routes
    .filter((r) => r.re.test(pathname) && r.methods.includes(method))
    .sort((a, b) => (a.template.match(/\{/g)?.length ?? 0) - (b.template.match(/\{/g)?.length ?? 0));
  return hits.length ? `${method} ${hits[0].template}` : null;
}

/**
 * Follow `$ref` / `allOf` / nullable `oneOf: [{type: null}, {$ref}]` to the
 * schema that carries `enum` or `type`.
 */
function resolve(s: Schema | undefined): Schema | undefined {
  if (!s) return undefined;
  if (s.$ref) return resolve(schemas[s.$ref.split('/').pop()!]);
  const wrapped = (s.allOf ?? s.oneOf ?? s.anyOf)?.filter((m) => m.type !== 'null');
  if (wrapped && wrapped.length === 1) return resolve(wrapped[0]);
  return s;
}

/* ------------------------------------------------------------------------ */
/*  Representative calls                                                    */
/* ------------------------------------------------------------------------ */

type Call =
  | { args: unknown[] }          // async wrapper: requests are recorded and matched
  | { url: unknown[] }           // sync URL builder: result matched as GET
  | 'pure';                      // never touches the network

const CALLS: Record<string, Record<string, Call>> = {
  auth: {
    login: { args: [{ username: 'u', password: 'p' }] },
    logout: { args: ['tok'] },
    refreshToken: { args: ['tok'] },
    LoginError: 'pure',
  },
  ai: {
    listAiDatasets: { args: [] },
    getAiDataset: { args: [1] },
    createAiDataset: { args: [{ name: 'COCO', num_classes: 80 }] },
    updateAiDataset: { args: [1, { name: 'COCO' }] },
    deleteAiDataset: { args: [1] },
    listAiModels: { args: [] },
    getAiModel: { args: [1] },
    createAiModel: { args: [{ name: 'yolov8n', framework: 'ONNX' }] },
    updateAiModel: { args: [1, { enabled: 0 }] },
    deleteAiModel: { args: [1] },
    listAiObjectClasses: { args: [{ dataset_id: 1 }] },
    getAiObjectClass: { args: [1] },
    createAiObjectClass: { args: [{ dataset_id: 1, class_name: 'person', class_index: 0 }] },
    updateAiObjectClass: { args: [1, { class_name: 'person' }] },
    deleteAiObjectClass: { args: [1] },
  },
  configs: {
    getConfigs: { args: [] },
    getConfig: { args: ['ZM_WEB_TITLE'] },
    getConfigCategories: { args: [] },
    updateConfig: { args: ['ZM_WEB_TITLE', 'x'] },
  },
  controls: {
    listControls: { args: [] },
    getControl: { args: [1] },
    createControl: { args: [{ name: 'c' }] },
    updateControl: { args: [1, { name: 'c' }] },
    deleteControl: { args: [1] },
    summarizeCapabilities: 'pure',
    cloneControlName: 'pure',
    cloneControlSeed: 'pure',
  },
  cronJobs: {
    listCronJobs: { args: [] },
    createCronJob: { args: [{ name: 'n', command: '/bin/true', schedule: '0 3 * * *', server_id: null, enabled: false }] },
    updateCronJob: { args: [1, { enabled: false }] },
    deleteCronJob: { args: [1] },
  },
  events: {
    updateEvent: { args: [1, { notes: 'n' }] },
    getEvents: { args: [] },
    getEvent: { args: [1] },
    deleteEvent: { args: [1] },
    getEventCounts: { args: [24] },
    getEventCountsByMonitor: { args: [24] },
    getEventInfo: { args: [1] },
    getEventVideoUrl: { url: [1] },
    getEventThumbnailUrl: { url: [1] },
    getEventStreamUrl: { url: [1] },
    getEventPlaylistUrl: { url: [1] },
    isEventSortField: 'pure',
    legacySortFieldToApi: 'pure',
  },
  eventData: {
    listEventData: { args: [{ event_id: 1 }] },
    getEventData: { args: [1] },
  },
  eventVideos: {
    listEventVideos: { args: [1] },
    generateEventVideo: { args: [1, {}] },
    deleteEventVideo: { args: [1, 'a.mp4'] },
    getEventVideoFileUrl: { url: [1, 'a.mp4'] },
    exportEvents: { args: [{ ids: [1] }] },
    listMediaJobs: { args: [] },
    getMediaJob: { args: [1] },
    deleteMediaJob: { args: [1] },
  },
  encoderTemplates: {
    listEncoderTemplates: { args: [] },
    getEncoderTemplate: { args: [1] },
    createEncoderTemplate: { args: [{ encoder: 'libx264', name: 'n', params: '' }] },
    updateEncoderTemplate: { args: [1, { name: 'n' }] },
    deleteEncoderTemplate: { args: [1] },
  },
  menuItems: {
    listMenuItems: { args: [] },
    getSystemMenu: { args: [] },
    getMenuItem: { args: [1] },
    createMenuItem: { args: [{ menu_key: 'Console' }] },
    updateMenuItem: { args: [1, { enabled: false }] },
    deleteMenuItem: { args: [1] },
    resetMenuItems: { args: [] },
  },
  monitorActions: {
    listMonitorActions: { args: [1] },
    listMonitorActionTargets: { args: [1] },
    getMonitorAction: { args: [1, 2] },
    createMonitorAction: { args: [1, { target_monitor_id: 2, action_type: 'LightOn' }] },
    updateMonitorAction: { args: [1, 2, { enabled: false }] },
    deleteMonitorAction: { args: [1, 2] },
    runMonitorAction: { args: [1, 2] },
  },
  notifications: {
    listNotifications: { args: [] },
    getNotification: { args: [1] },
    createNotification: { args: [{ token: 't', platform: 'web' }] },
    updateNotification: { args: [1, { interval: 60 }] },
    deleteNotification: { args: [1] },
  },
  roles: {
    listRoles: { args: [] },
    getRole: { args: [1] },
    createRole: { args: [{ name: 'r' }] },
    updateRole: { args: [1, { name: 'r' }] },
    deleteRole: { args: [1] },
    listRoleMonitorPermissions: { args: [1] },
    setRoleMonitorPermission: { args: [1, 2, 'View'] },
    clearRoleMonitorPermission: { args: [1, 2] },
    listRoleGroupPermissions: { args: [1] },
    setRoleGroupPermission: { args: [1, 2, 'Edit'] },
    clearRoleGroupPermission: { args: [1, 2] },
  },
  eventSummaries: {
    listEventSummaries: { args: [] },
    getEventSummary: { args: [1] },
  },
  filters: {
    parseFilterQuery: 'pure',
    serializeFilterQuery: 'pure',
    listFilters: { args: [] },
    getFilter: { args: [1] },
    createFilter: { args: [{ name: 'f', query: '{}' }] },
    updateFilter: { args: [1, { name: 'f' }] },
    deleteFilter: { args: [1] },
    previewFilter: { args: [{ terms: [] }] },
  },
  frames: {
    listFrames: { args: [{ event_id: 1 }] },
    getAllFramesForEvent: { args: [1] },
    getEventFrameImageUrl: { url: [1, 'alarm'] },
  },
  groups: {
    listGroups: { args: [] },
    getGroup: { args: [1] },
    createGroup: { args: ['g'] },
    updateGroup: { args: [1, 'g'] },
    deleteGroup: { args: [1] },
    listGroupMonitors: { args: [] },
    attachMonitorToGroup: { args: [1, 2] },
    detachMonitorFromGroup: { args: [1] },
  },
  groupsPermissions: {
    listGroupsPermissions: { args: [] },
    getGroupPermission: { args: [1] },
    createGroupPermission: { args: [{ group_id: 1, user_id: 1, permission: 'View' }] },
    updateGroupPermission: { args: [1, 'View'] },
    deleteGroupPermission: { args: [1] },
  },
  locale: {
    getLocale: { args: [] },
  },
  me: {
    getMe: { args: [] },
    changeMyPassword: { args: [{ current_password: 'a', new_password: 'b' }] },
  },
  logs: {
    listLogs: { args: [] },
    listLogComponents: { args: [] },
    getLog: { args: [1] },
    clearLogs: { args: [] },
    isLogMinLevel: 'pure',
    isLogSortField: 'pure',
    levelLabel: 'pure',
    levelColor: 'pure',
    levelRowTint: 'pure',
  },
  'monitors-crud': {
    toCreatePayload: 'pure',
    createMonitor: { args: [{ name: 'm', storage_id: 1 }] },
    postMonitor: { args: [MONITOR_CREATE_DEFAULTS] },
    deleteMonitor: { args: [1] },
    patchMonitor: { args: [1, { name: 'm' }] },
  },
  monitors: {
    canonicalEnum: 'pure',
    getMonitors: { args: [] },
    getAllMonitors: { args: [{ include_deleted: true }] },
    getMonitor: { args: [1] },
    updateMonitor: { args: [1, { name: 'm' }] },
    deleteMonitor: { args: [1] },
    controlMonitorAlarm: { args: [1, { action: 'status' }] },
    startLiveStream: { args: [1] },
    stopLiveStream: { args: [1] },
    getLiveStats: { args: [1] },
    getLiveSessions: { args: [] },
    getMonitorSnapshotUrl: { url: [1] },
    getHlsPlaylistUrl: { url: [1] },
    getWebRtcWebsocketUrl: { url: [1] },
  },
  monitorStatus: {
    getMonitorStatuses: { args: [] },
    getMonitorStatus: { args: [1] },
    getAudioLevel: { args: [1] },
  },
  zmnext: {
    getZmNextStatus: { args: [1] },
    streamMonitorEvents: { args: [1, new AbortController().signal, () => {}] },
    getMonitorPipeline: { args: [1] },
    switchToZmNext: { args: [1] },
    switchToZmc: { args: [1] },
    getMonitorDetection: { args: [1] },
    saveMonitorDetection: { args: [1, { conf_threshold: 0.5 }] },
    clearMonitorDetection: { args: [1] },
    checkMonitorPipeline: { args: [1, { plugins: [] }] },
    saveMonitorPipeline: { args: [1, { plugins: [] }] },
    clearMonitorPipeline: { args: [1] },
    getZmNextPlugins: { args: [] },
    getZmNextModels: { args: [] },
    streamMonitorDetections: { args: [1, new AbortController().signal, () => {}] },
  },
  monitorsPermissions: {
    listMonitorsPermissions: { args: [] },
    getMonitorPermission: { args: [1] },
    createMonitorPermission: { args: [{ monitor_id: 1, user_id: 1, permission: 'View' }] },
    updateMonitorPermission: { args: [1, 'View'] },
    deleteMonitorPermission: { args: [1] },
  },
  montageLayouts: {
    listMontageLayouts: { args: [] },
    createMontageLayout: { args: [{ name: 'l', positions: '{}', user_id: 1 }] },
    updateMontageLayout: { args: [1, { name: 'l' }] },
    deleteMontageLayout: { args: [1] },
  },
  ptz: {
    getProtocols: { args: [] },
    getCapabilities: { args: [1] },
    getStatus: { args: [1] },
    move: { args: [1, 'up'] },
    stopMove: { args: [1] },
    zoom: { args: [1, 'in'] },
    stopZoom: { args: [1] },
    focus: { args: [1, 'near'] },
    stopFocus: { args: [1] },
    iris: { args: [1, 'open'] },
    stopIris: { args: [1] },
    power: { args: [1, 'wake'] },
    home: { args: [1] },
    gotoPreset: { args: [1, 2] },
    setPreset: { args: [1, 2, 'p'] },
    clearPreset: { args: [1, 2] },
    moveRelative: { args: [1, {}] },
    moveAbsolute: { args: [1, {}] },
    getLightStatus: { args: [1] },
    light: { args: [1, 'on'] },
    indicatorLight: { args: [1, 'off'] },
    playAudio: { args: [1, 1] },
    stopAudio: { args: [1] },
    audioVolume: { args: [1, 'up'] },
  },
  reports: {
    listReports: { args: [] },
    getReport: { args: [1] },
    createReport: { args: [{ name: 'r' }] },
    updateReport: { args: [1, { name: 'r' }] },
    deleteReport: { args: [1] },
    getEventAudit: { args: [] },
  },
  servers: {
    listServers: { args: [] },
    createServer: {
      args: [{
        name: 's', protocol: 'https', hostname: 'h', port: 443,
        path_to_index: '/zm/index.php', path_to_zms: '/zm/cgi-bin/nph-zms', path_to_api: '/zm/api',
        latitude: 1, longitude: 2,
        zmstats: true, zmaudit: false, zmtrigger: true, zmeventnotification: false,
        status: 'Unknown',
      }],
    },
    updateServer: {
      args: [1, {
        name: 's', protocol: 'http', hostname: 'h', port: 80,
        path_to_index: '/i', path_to_zms: '/z', path_to_api: '/a',
        latitude: null, longitude: null,
        zmstats: false, zmaudit: true, zmtrigger: false, zmeventnotification: true,
        status: 'Running',
      }],
    },
    deleteServer: { args: [1] },
  },
  stats: {
    listStats: { args: [{ event_id: 1, frame_id: 2 }] },
    getAllStatsForEvent: { args: [1] },
  },
  states: {
    listStates: { args: [] },
    getState: { args: [1] },
    createState: { args: [{ name: 's', definition: '' }] },
    updateState: { args: [1, { name: 's' }] },
    deleteState: { args: [1] },
    applyState: { args: ['default'] },
    changeDaemonState: { args: ['start'] },
    composeDefinition: 'pure',
    parseDefinition: 'pure',
  },
  storage: {
    getStorageList: { args: [] },
    createStorage: { args: [{ name: 's', path: '/x', type: 'local', enabled: 1, do_delete: 0 }] },
    updateStorage: { args: [1, { enabled: 0 }] },
    deleteStorage: { args: [1] },
  },
  system: {
    answerPrivacyStatement: { args: [true] },
    getVersion: { args: [] },
    getDaemons: { args: [] },
    getDaemon: { args: ['zmc'] },
    startDaemon: { args: ['zmc'] },
    stopDaemon: { args: ['zmc'] },
    restartDaemon: { args: ['zmc'] },
    getSystemStatus: { args: [] },
    systemStartup: { args: [] },
    systemShutdown: { args: [] },
    systemRestart: { args: [] },
    getServerStats: { args: [] },
    statNumber: 'pure',
    getHealthCheck: { args: [] },
    systemLogRotate: { args: [] },
    getAlarmSoundUrl: { url: ['snap.ogg'] },
  },
  tags: {
    listTags: { args: [] },
    createTag: { args: ['t'] },
    renameTag: { args: [1, 't'] },
    deleteTag: { args: [1] },
    getTagDetail: { args: [1] },
    attachTag: { args: [1, 2] },
    detachTag: { args: [1, 2] },
  },
  userPreferences: {
    listUserPreferences: { args: [] },
  },
  users: {
    getUsers: { args: [] },
    getUser: { args: [1] },
    createUser: { args: [{ username: 'u', password: 'p' }] },
    updateUser: { args: [1, { username: 'u' }] },
    deleteUser: { args: [1] },
  },
  zones: {
    listZonesForMonitor: { args: [1] },
    createZone: {
      args: [1, {
        name: 'z', type: 'Active', units: 'Pixels', coords: '0,0 1,0 1,1', num_coords: 3,
        check_method: 'Blobs',
        min_pixel_threshold: 25, max_pixel_threshold: null,
        min_alarm_pixels: 1, max_alarm_pixels: 2,
        filter_x: 3, filter_y: 3,
        min_filter_pixels: 1, max_filter_pixels: 2,
        min_blob_pixels: 1, max_blob_pixels: 2,
        min_blobs: 1, max_blobs: 2,
        alarm_rgb: 16711680, overload_frames: 0, extend_alarm_frames: 0,
      }],
    },
    updateZone: {
      args: [1, {
        name: 'z', type: 'Inclusive', units: 'Percent', coords: '0,0 1,0 1,1',
        check_method: 'FilteredPixels',
        min_pixel_threshold: 25, max_pixel_threshold: null,
        min_alarm_pixels: 1, max_alarm_pixels: 2,
        filter_x: 3, filter_y: 3,
        min_filter_pixels: 1, max_filter_pixels: 2,
        min_blob_pixels: 1, max_blob_pixels: 2,
        min_blobs: null, max_blobs: 2,
        alarm_rgb: 255, overload_frames: 7, extend_alarm_frames: 8,
      }],
    },
    deleteZone: { args: [1] },
    listZonePresets: { args: [] },
    createZonePreset: {
      args: [{
        name: 'p', type: 'Active', units: 'Percent', check_method: 'Blobs',
        min_pixel_threshold: 25, max_pixel_threshold: null,
        min_alarm_pixels: 1, max_alarm_pixels: 2,
        filter_x: 3, filter_y: 3,
        min_filter_pixels: 1, max_filter_pixels: 2,
        min_blob_pixels: 1, max_blob_pixels: 2,
        min_blobs: 1, max_blobs: null,
        overload_frames: 0, extend_alarm_frames: 0,
      }],
    },
    deleteZonePreset: { args: [1] },
    parseCoords: 'pure',
    serializeCoords: 'pure',
    insertMidpoint: 'pure',
  },
  // Wave 4 — monitor editor lookups, presets and ONVIF discovery.
  manufacturers: {
    listManufacturers: { args: [] },
    createManufacturer: { args: ['m'] },
  },
  models: {
    listModels: { args: [{ manufacturer_id: 1 }] },
    createModel: { args: [{ name: 'm', manufacturer_id: 1 }] },
  },
  monitorPresets: {
    listMonitorPresets: { args: [] },
  },
  controlPresets: {
    listControlPresets: { args: [{ monitor_id: 1 }] },
  },
  discovery: {
    probeCameras: { args: [2000] },
    inspectCamera: { args: [{ xaddr: 'http://cam/onvif/device_service', username: '', password: '' }] },
    onboardCamera: { args: [{ xaddr: 'http://cam/onvif/device_service', username: '', password: '' }] },
  },
};

/**
 * Drift in modules this test's owner could not fix. Each entry must still
 * be drifted — a stale entry fails the test so the list only shrinks.
 */
const KNOWN_DRIFT: Record<string, string> = {
};

/* ------------------------------------------------------------------------ */
/*  Wrapper modules                                                         */
/* ------------------------------------------------------------------------ */

type Fn = (...a: unknown[]) => unknown;
const modules = import.meta.glob<Record<string, unknown>>(
  ['./*.ts', '!./*.test.ts', '!./client.ts', '!./base.ts', '!./index.ts'],
  { eager: true },
);
const moduleName = (file: string) => file.replace(/^\.\//, '').replace(/\.ts$/, '');

/** Every callable export, with `ptz.move` style names for namespace objects. */
function callables(mod: Record<string, unknown>): Record<string, Fn> {
  const out: Record<string, Fn> = {};
  for (const [name, value] of Object.entries(mod)) {
    if (typeof value === 'function') out[name] = value as Fn;
    else if (value && typeof value === 'object' && !Array.isArray(value)
      && Object.values(value).length > 0 && Object.values(value).every((v) => typeof v === 'function')) {
      for (const [k, v] of Object.entries(value)) out[k] = v as Fn;
    }
  }
  return out;
}

/* ------------------------------------------------------------------------ */
/*  Recorder                                                                */
/* ------------------------------------------------------------------------ */

let recorded: Array<{ method: string; pathname: string }> = [];
const GENERIC_BODY = {
  id: 1, items: [{ id: 1 }], total: 1, per_page: 1, current_page: 1, last_page: 1,
  counts: {}, access_token: 't', refresh_token: 't', expire_in: 60, token_type: 'Bearer',
};
const server = setupServer(
  http.all('*', ({ request }) => {
    recorded.push({ method: request.method, pathname: new URL(request.url).pathname });
    return HttpResponse.json(GENERIC_BODY);
  }),
);

beforeAll(() => {
  useAuthStore.setState({ accessToken: 'test', refreshToken: 'test', user: null, isAuthenticated: true });
  server.listen({ onUnhandledFrame: 'error' });
});
afterAll(() => {
  server.close();
  useAuthStore.getState().clearAuth();
});

/* ------------------------------------------------------------------------ */
/*  (a) every wrapper hits a method+path the spec serves                    */
/* ------------------------------------------------------------------------ */

describe('API wrappers match the OpenAPI paths', () => {
  it('every exported wrapper has a representative call in CALLS', () => {
    const missing: string[] = [];
    const stale: string[] = [];
    for (const [file, mod] of Object.entries(modules)) {
      const name = moduleName(file);
      const fns = callables(mod);
      for (const fn of Object.keys(fns)) if (!CALLS[name]?.[fn]) missing.push(`${name}.${fn}`);
      for (const fn of Object.keys(CALLS[name] ?? {})) if (!fns[fn]) stale.push(`${name}.${fn}`);
    }
    expect(missing, 'wrappers with no CALLS entry').toEqual([]);
    expect(stale, 'CALLS entries with no wrapper').toEqual([]);
  });

  const drifted = new Set<string>();
  // Every operation the wrappers reach. The nightly spec diff
  // (scripts/openapi-diff.mjs) fails only when one of these drifts, and gets
  // the list by running this file with ZM_CALLED_OPERATIONS_OUT set.
  const called = new Set<string>();

  for (const [file, mod] of Object.entries(modules)) {
    const name = moduleName(file);
    const fns = callables(mod);
    for (const [fn, call] of Object.entries(CALLS[name] ?? {})) {
      if (call === 'pure' || !fns[fn]) continue;
      const id = `${name}.${fn}`;

      it(id, async () => {
        let hits: Array<{ method: string; pathname: string }>;
        if ('url' in call) {
          const out = fns[fn](...call.url);
          expect(typeof out).toBe('string');
          hits = [{ method: 'GET', pathname: new URL(out as string, 'http://localhost').pathname }];
        } else {
          recorded = [];
          try { await fns[fn](...call.args); } catch { /* response shape is irrelevant here */ }
          hits = recorded;
          expect(hits.length, `${id} issued no request`).toBeGreaterThan(0);
        }
        for (const h of hits) {
          const op = operationFor(h.method, h.pathname);
          if (op) called.add(op);
        }
        const unmatched = hits.filter((h) => !routeFor(h.method, h.pathname)).map((h) => `${h.method} ${h.pathname}`);
        if (KNOWN_DRIFT[id]) {
          if (unmatched.length > 0) drifted.add(id);
          return;
        }
        expect(unmatched, `${id} → not in spec`).toEqual([]);
      });
    }
  }

  it('KNOWN_DRIFT entries are still drifted (remove fixed ones)', () => {
    expect([...drifted].sort()).toEqual(Object.keys(KNOWN_DRIFT).sort());
  });

  it('records the operations src/api/ calls', () => {
    expect(called.size).toBeGreaterThan(0);
    const out = process.env.ZM_CALLED_OPERATIONS_OUT;
    if (out) writeFileSync(out, JSON.stringify([...called].sort(), null, 2) + '\n');
  });
});

/* ------------------------------------------------------------------------ */
/*  (b)+(c) monitor editor fields vs UpdateMonitorRequest                   */
/* ------------------------------------------------------------------------ */

describe('monitor editor fields match UpdateMonitorRequest', () => {
  const update = schemas.UpdateMonitorRequest.properties!;
  // Both skins' catalogues edit the same draft, so both are held to the schema.
  const fields = columnFields([...TABS, ...CLASSIC_TABS]);

  it('every field key is a request property', () => {
    const unknown = fields.map((f) => f.key).filter((k) => !(k in update));
    expect(unknown).toEqual([]);
  });

  // Request properties neither editor offers, each for a reason, so a new
  // column the request starts accepting fails here until someone places it.
  const NOT_EDITED: Record<string, string> = {
    analysis_image_opacity: 'in no legacy form and read by no 1.39.41 daemon',
    object_detection: 'in no legacy form and read by no 1.39.41 daemon',
    object_detection_model: 'in no legacy form and read by no 1.39.41 daemon',
    object_detection_nms_threshold: 'in no legacy form and read by no 1.39.41 daemon',
    object_detection_object_threshold: 'in no legacy form and read by no 1.39.41 daemon',
    cpu_affinity: 'new in ZoneMinder 1.39.62; the editors follow 1.39.59',
    enabled: 'monitor.php has no Enabled row since Capturing replaced it; the console toggles it',
    rtsp_describe: 'gone from monitor.php in 1.39',
    sequence: 'set by the console’s drag-to-sort',
    triggers: 'X10 only, which is not built',
    zone_count: 'kept by the zone editor',
  };

  it('every request property is edited by a catalogue or listed as not edited', () => {
    const edited = new Set(fields.map((f) => f.key));
    const missing = Object.keys(update).filter((k) => !edited.has(k) && !(k in NOT_EDITED));
    expect(missing).toEqual([]);
    expect(Object.keys(NOT_EDITED).filter((k) => edited.has(k) || !(k in update))).toEqual([]);
  });

  for (const f of fields.filter((f) => (f.kind === 'select' || f.kind === 'radio') && f.options)) {
    it(`${f.key} (${f.label}) options are members of the request schema`, () => {
      const schema = resolve(update[f.key]);
      expect(schema, `${f.key} has no resolvable schema`).toBeDefined();
      const values = [...f.options!, ...(f.storedOnlyOptions ?? [])].map((o) => o.value);
      if (schema!.enum) {
        const bad = values.filter((v) => !schema!.enum!.includes(v));
        expect(bad, `${f.key} options outside enum ${JSON.stringify(schema!.enum)}`).toEqual([]);
      } else {
        const types = ([] as string[]).concat(schema!.type ?? []);
        const ok = types.includes('integer') || types.includes('number')
          ? values.every((v) => typeof v === 'number')
          : values.every((v) => typeof v === 'string');
        expect(ok, `${f.key} option types do not match ${JSON.stringify(types)}`).toBe(true);
      }
    });
  }
});

/* ------------------------------------------------------------------------ */
/*  (d)+(e) create defaults and enum vocabularies vs CreateMonitorRequest   */
/* ------------------------------------------------------------------------ */

describe('MONITOR_CREATE_DEFAULTS match CreateMonitorRequest', () => {
  const create = schemas.CreateMonitorRequest;
  const props = create.properties!;
  const keys = Object.keys(MONITOR_CREATE_DEFAULTS);

  it('carries only request properties', () => {
    expect(keys.filter((k) => !(k in props))).toEqual([]);
  });

  it('carries every required property', () => {
    expect((create.required ?? []).filter((k) => !keys.includes(k))).toEqual([]);
  });

  it('enum-valued defaults are enum members', () => {
    const bad: string[] = [];
    for (const [k, v] of Object.entries(MONITOR_CREATE_DEFAULTS)) {
      const e = resolve(props[k])?.enum;
      if (e && v != null && !e.includes(v)) bad.push(`${k}=${String(v)}`);
    }
    expect(bad).toEqual([]);
  });

  it('the legacy new-monitor overrides are request properties with enum-valid values', () => {
    const bad: string[] = [];
    for (const [k, v] of Object.entries(LEGACY_NEW_MONITOR)) {
      if (!(k in props)) { bad.push(`${k} unknown`); continue; }
      const e = resolve(props[k])?.enum;
      if (e && v != null && !e.includes(v)) bad.push(`${k}=${String(v)}`);
    }
    expect(bad).toEqual([]);
  });

  it('deleted is the boolean the request schema wants', () => {
    // Nullable since the 2026-10-19 build; the default is still a boolean.
    expect(resolve(props.deleted)?.type).toContain('boolean');
    expect(typeof MONITOR_CREATE_DEFAULTS.deleted).toBe('boolean');
  });
});

describe('MONITOR_ENUMS mirror the request enums', () => {
  const props = schemas.UpdateMonitorRequest.properties!;
  for (const [field, members] of Object.entries(MONITOR_ENUMS)) {
    it(field, () => {
      expect([...members].sort()).toEqual([...(resolve(props[field])!.enum as string[])].sort());
    });
  }
});

/* ------------------------------------------------------------------------ */
/*  (f) wave-4 field metadata vs the schema                                 */
/* ------------------------------------------------------------------------ */

describe('monitor editor field metadata matches the request schema', () => {
  const update = schemas.UpdateMonitorRequest.properties!;
  const fields = columnFields([...TABS, ...CLASSIC_TABS]);
  const types = resolve(update.type)!.enum as string[];

  it('selects with a null option are nullable in the schema', () => {
    const bad = fields
      .filter((f) => f.nullOption)
      .filter((f) => !([] as string[]).concat(resolve(update[f.key])!.type ?? []).includes('null'))
      .map((f) => f.key);
    expect(bad).toEqual([]);
  });

  it('every `show` type is a MonitorType enum member', () => {
    const used = new Set(fields.flatMap((f) => [...(f.show?.types ?? []), ...(f.show?.notTypes ?? [])]));
    expect([...used].filter((t) => !types.includes(t))).toEqual([]);
  });

  it('numeric bounds never sit below the schema minimum', () => {
    const bad = fields
      .filter((f) => f.min != null)
      .filter((f) => { const min = resolve(update[f.key])?.minimum; return min != null && f.min! < min; })
      .map((f) => f.key);
    expect(bad).toEqual([]);
  });

  it('lookup selects bind to integer foreign keys', () => {
    const lookups = fields.filter((f) => /-select$/.test(f.kind) && f.kind !== 'select');
    const bad = lookups
      .filter((f) => !([] as string[]).concat(resolve(update[f.key])!.type ?? []).includes('integer'))
      .map((f) => `${f.kind}:${f.key}`);
    expect(bad).toEqual([]);
  });
});
