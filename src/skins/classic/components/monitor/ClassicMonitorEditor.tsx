import { useState, type ReactNode } from 'react';
import { clsx } from 'clsx';
import { useTranslation } from 'react-i18next';
import { useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Calendar, ListOrdered, Rss } from 'lucide-react';
import { listGroups } from '@/api/groups';
import { useToast } from '@/components/common/toastStore';
import { buildGroupTree } from '@/features/groups/tree';
import { useManufacturerLookup, useModelLookup, type CreatableLookup } from '@/features/monitors/editor/relationLookups';
import { Modal } from '@/components/common/Modal';
import { usePerms } from '@/features/auth/usePerms';
import { useClassicMonitorTabs } from '@/features/monitors/editor/classicFields';
import { cautionFor, editLinkId, isFieldLocked, visibleFields, type FieldDef, type FieldValue } from '@/features/monitors/editor/fields';
import { aspectOf, useAspectLock } from '@/features/monitors/editor/aspectLock';
import { FieldInput } from '@/features/monitors/editor/FieldInput';
import { storedOnly } from '@/features/monitors/editor/editorState';
import { useMonitorEditor, type MonitorEditorSeed, type MonitorEditorState } from '@/features/monitors/editor/useMonitorEditor';
import { usesZmNext } from '@/features/zmnext/engine';
import { DetectionSettings } from '@/features/zmnext/DetectionSettings';
import { ZMNEXT_IGNORED_FIELDS } from '@/features/zmnext/ignoredSettings';
import type { FormLook } from '@/features/zmnext/schema/formLook';
import type { Monitor } from '@/types';
import { ClassicButton, ClassicIconButton } from '../Button';
import { ClassicHeader, ClassicPage } from '../Page';
import { ClassicChosen } from '../Chosen';
import { classicButtonClass, classicIconSquareClass } from '../buttonClass';
import { ClassicMonitorActions } from './ClassicMonitorActions';
import { ClassicOptionHelp } from './ClassicOptionHelp';
import { ClassicLinkedMonitors } from './ClassicLinkedMonitors';
import { ClassicMonitorPreset } from './ClassicMonitorPreset';
import { ClassicOnvifProbe } from './ClassicOnvifProbe';

interface ClassicMonitorEditorProps {
  /** The monitor to edit; omit with `seed` for Add / Clone. */
  monitor?: Monitor;
  seed?: MonitorEditorSeed;
  /** Cancel and Save and close (legacy: both go to the console). */
  onClose: () => void;
  /** Back (legacy `history.back()`). Defaults to `onClose`. */
  onBack?: () => void;
  /** Grey Back out (legacy: no referrer, so nothing to go back to). */
  backDisabled?: boolean;
  onCreated?: (monitor: Monitor) => void;
  /** Legacy `?tab=`: the tab to open on, and where to report a tab change. */
  initialTab?: string;
  onTabChange?: (tab: string) => void;
}

/** Legacy `ul.form > li`: a 290px label column, its text against the inputs. */
const classicRow = 'flex flex-wrap items-start gap-x-2.5 py-1';
const classicRowLabel = 'w-[290px] shrink-0 pt-0.5 text-end';

/** Legacy Bootstrap-flat field recipe. */
const classicInput = (invalid: boolean) =>
  clsx(
    'px-2 py-0.5 text-sm bg-white border rounded-sm text-zinc-900 placeholder:text-zinc-400',
    'focus:outline-none focus:border-[#337ab7] focus:ring-1 focus:ring-[#337ab7]',
    invalid ? 'border-[#d9534f]' : 'border-zinc-400',
  );

/** The same rows for a form built from a zm-next schema. */
const classicLook: FormLook = {
  grid: 'text-sm text-zinc-900',
  row: classicRow,
  wide: classicRow,
  label: 'w-[290px] max-w-full shrink-0 pt-0.5 sm:text-end',
  group: 'min-w-0',
  section: 'pt-3 pb-1 mb-1 text-sm text-zinc-900 font-semibold border-b border-zinc-300',
  heading: 'pt-3 pb-1 mb-1 font-semibold',
  hint: 'mt-1 text-zinc-600',
  error: 'mt-1 text-[#a94442]',
  control: (invalid) => clsx(classicInput(invalid), 'max-w-full disabled:opacity-50'),
};

/**
 * Classic skin's monitor editor: legacy `?view=monitor&mid=` (and Add /
 * Clone) as `monitor.php` lays it out — the pill rail down the side
 * (Zones is a link), the mini header with Back, Refresh, the title and
 * the ONVIF / Presets buttons, one `label: input` row per field, and
 * Save / Save and close / Cancel under the form. Fields come from the
 * classic catalogue (`classicFields.ts`); state and verbs from the shared
 * {@link useMonitorEditor}.
 *
 * Rendered in the page under the classic nav, not as an overlay, since
 * legacy opens it as its own page.
 */
export function ClassicMonitorEditor(props: ClassicMonitorEditorProps) {
  const qc = useQueryClient();
  // Refresh (legacy reload) throws the draft away and reads the row again.
  const [generation, setGeneration] = useState(0);
  const refresh = () => {
    if (props.monitor) void qc.invalidateQueries({ queryKey: ['monitor', props.monitor.id] });
    setGeneration((g) => g + 1);
  };
  return (
    <ClassicMonitorEditorBody
      key={`${props.monitor?.id ?? 'new'}-${generation}`}
      {...props}
      onRefresh={refresh}
    />
  );
}

function ClassicMonitorEditorBody({
  monitor, seed, onClose, onBack, backDisabled, onCreated, initialTab, onTabChange, onRefresh,
}: ClassicMonitorEditorProps & { onRefresh: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { can } = usePerms();
  const tabs = useClassicMonitorTabs();
  const onZmNext = usesZmNext(monitor);
  const ed = useMonitorEditor({ tabs, monitor, seed, onClose, onCreated, initialTab,
    ignored: onZmNext ? ZMNEXT_IGNORED_FIELDS : undefined,
    // Legacy validateForm: alert(errors.join("\n")). The fields keep their messages, which a screen reader finds.
    onRefused: (messages) => window.alert(messages.join('\n')) });
  const canEdit = can('monitors', 'Edit');
  const showEvents = !!monitor && can('events', 'View');
  const [dialog, setDialog] = useState<'leave' | null>(null);
  // Legacy opens these as pages of their own (`?view=monitorpreset&mid=`,
  // `?view=onvifprobe&mid=`). Here they take the editor's place, so the
  // unsaved draft they write into is still there when they close.
  const [subPage, setSubPage] = useState<'preset' | 'onvif' | null>(null);

  const selectTab = (id: string) => {
    ed.setActiveTab(id);
    onTabChange?.(id);
  };

  const toZones = () => {
    if (!monitor) return;
    void navigate({ to: '/monitors/$monitorId/zones', params: { monitorId: String(monitor.id) } });
  };
  // Legacy asks before leaving for Zones with unsaved edits: Save / Do not save / Cancel.
  const openZones = () => {
    if (ed.diffCount > 0) setDialog('leave');
    else toZones();
  };

  const title = monitor
    ? t('Monitor - {{id}} - {{name}}', { id: monitor.id, name: monitor.name })
    : t('Monitor - {{name}}', { name: String(ed.draft.name ?? '') });

  if (subPage) {
    const Page = subPage === 'preset' ? ClassicMonitorPreset : ClassicOnvifProbe;
    return <Page onApply={ed.applyValues} onClose={() => setSubPage(null)} />;
  }

  return (
    <ClassicPage>
      <div className="flex gap-3 items-start" data-testid="monitor-editor">
        <nav aria-label={t('Monitor tabs')} className="w-40 shrink-0">
          <ul className="flex flex-col gap-1">
            {ed.tabs.map((tab) => {
              const active = tab.id === ed.activeTabDef.id;
              const isZones = tab.navigatesTo === 'zones';
              const disabled = isZones && ed.isNew;
              const errors = ed.tabErrorCount[tab.id] ?? 0;
              return (
                <li key={tab.id}>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-current={active ? 'page' : undefined}
                    onClick={() => (isZones ? openZones() : selectTab(tab.id))}
                    className={clsx(
                      'w-full text-start px-3 py-1.5 text-sm rounded-sm transition-colors',
                      'disabled:opacity-50 disabled:cursor-not-allowed',
                      active ? 'bg-[#337ab7] text-white' : 'text-[#337ab7] hover:bg-zinc-100',
                    )}
                  >
                    {tab.label}
                    {/* Decorative: each invalid field announces itself with role=alert. */}
                    {errors > 0 && <span className="ms-1 text-[#d9534f]" aria-hidden>•</span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="flex-1 min-w-0">
          <ClassicHeader
            title={title}
            onBack={onBack ?? onClose}
            backDisabled={backDisabled}
            onRefresh={onRefresh}
            end={canEdit ? (
              <>
                <ClassicIconButton aria-label={t('ONVIF')} onClick={() => setSubPage('onvif')}>
                  <Rss size={16} aria-hidden />
                </ClassicIconButton>
                <ClassicIconButton aria-label={t('Presets')} onClick={() => setSubPage('preset')}>
                  <ListOrdered size={16} aria-hidden />
                </ClassicIconButton>
              </>
            ) : undefined}
            // Legacy #eventsBtn (monitor.php:490-503): this monitor's events,
            // for a saved monitor and Events view. A blue btn-normal in a
            // slot of its own between the title and the right-hand buttons.
            middle={showEvents && monitor && (
              <Link
                to="/events"
                search={{ monitor_id: monitor.id }}
                aria-label={t('Events')}
                title={t('Events')}
                className={classicIconSquareClass}
              >
                <Calendar size={16} aria-hidden />
              </Link>
            )}
          >
            {canEdit && ed.clonedFrom && (
              <div className="px-3 py-1.5 text-sm rounded-sm border border-[#bce8f1] bg-[#d9edf7] text-[#31708f]">
                <span role="status">{t('Configuration cloned from Monitor: {{name}}', { name: ed.clonedFrom })}</span>
                {ed.cloneZones != null && (
                  <label className="ms-2">
                    <input type="checkbox" checked={ed.cloneZones} onChange={(e) => ed.setCloneZones(e.target.checked)} />
                    {' '}{t('Also clone the zones')}
                  </label>
                )}
              </div>
            )}
          </ClassicHeader>
          {onZmNext && (
            <p className="mb-2 text-sm text-zinc-600">
              {t("This monitor runs on zm-next. Settings it doesn't use are hidden and keep their saved values.")}
            </p>
          )}

          {ed.activeTabDef.panel === 'actions' ? (
            <ClassicMonitorActions actions={ed.actions} />
          ) : (
            <ul className="text-sm text-zinc-900">
              {visibleFields(ed.activeTabDef, ed.draft, ed.baseline, ed.fieldContext).map((f, i) => (
                <ClassicFieldRow key={`${f.key}-${i}`} field={f} ed={ed} />
              ))}
            </ul>
          )}

          {monitor && onZmNext && ed.activeTabDef.id === 'analysis' && (
            <DetectionSettings monitor={monitor} detection={ed.detection} look={classicLook} />
          )}

          {ed.saveError && (
            <p role="alert" className="mt-3 text-sm text-[#a94442]">{ed.saveError}</p>
          )}
          {ed.saving ? (
            <div role="status" className="mt-3 inline-block px-4 py-2 rounded-sm border border-[#bce8f1] bg-[#d9edf7] text-[#31708f]">
              <h2 className="text-base font-semibold">{t('Please Wait')}</h2>
              <p className="text-sm">{t('Monitor data is saved')}</p>
            </div>
          ) : (
            <div className="mt-3 pe-3 flex items-center justify-end gap-2">
              {/* Legacy: Save is disabled on a new monitor; only Save and close creates it. */}
              <ClassicButton tone="primary" disabled={!canEdit || ed.isNew || ed.busy} onClick={() => ed.save(false)}>
                {t('Save')}
              </ClassicButton>
              <ClassicButton tone="primary" disabled={!canEdit || ed.busy} onClick={() => ed.save(true)}>
                {t('Save and close')}
              </ClassicButton>
              <ClassicButton onClick={onClose}>{t('Cancel')}</ClassicButton>
            </div>
          )}
        </div>
      </div>

      <Modal isOpen={dialog === 'leave'} onClose={() => setDialog(null)} title={t('Action Confirmation')}>
        <p className="text-sm mb-3">{t('You are leaving the page.')}<br />{t('Want to save data?')}</p>
        <div className="flex justify-end gap-2">
          <ClassicButton onClick={() => setDialog(null)}>{t('Cancel')}</ClassicButton>
          <ClassicButton tone="danger" onClick={() => { setDialog(null); toZones(); }}>{t('Do not save')}</ClassicButton>
          <ClassicButton tone="primary" onClick={() => { setDialog(null); ed.save(false, toZones); }}>{t('Save')}</ClassicButton>
        </div>
      </Modal>
    </ClassicPage>
  );
}

/* ------------------------------------------------------------------------ */
/*  One `<li><label/> input</li>` row                                       */
/* ------------------------------------------------------------------------ */

function ClassicFieldRow({ field: f, ed }: { field: FieldDef; ed: MonitorEditorState }) {
  const { t } = useTranslation();
  const { can } = usePerms();
  const aspectLock = useAspectLock();

  if (f.kind === 'group') {
    return <li className="pt-3 pb-1 mb-1 font-semibold border-b border-zinc-300">{f.label}</li>;
  }

  const error = ed.fieldErrors[f.key];
  const value = ed.draft[f.key];
  const stored = ed.baseline[f.key];

  let control: ReactNode;
  const relationValue = (v: FieldValue) => (v == null || v === '' ? null : Number(v));
  if (f.kind === 'groups') {
    control = <ClassicGroupsSelect value={ed.groupsValue} onChange={ed.setGroups} label={f.label} />;
  } else if (f.kind === 'manufacturer-select') {
    control = (
      <ClassicManufacturerSelect
        label={f.label}
        value={relationValue(value)}
        onChange={(v) => ed.updateField(f.key, v)}
        newName={ed.newNames.manufacturer_id}
        onNewName={(n) => ed.setNewName('manufacturer_id', n)}
      />
    );
  } else if (f.kind === 'model-select') {
    control = (
      <ClassicModelSelect
        label={f.label}
        manufacturerId={relationValue(ed.draft.manufacturer_id)}
        value={relationValue(value)}
        onChange={(v) => ed.updateField(f.key, v)}
        newName={ed.newNames.model_id}
        onNewName={(n) => ed.setNewName('model_id', n)}
      />
    );
  } else if (f.kind === 'linked-monitors') {
    control = (
      <ClassicLinkedMonitors
        selfId={ed.monitorId}
        label={f.label}
        value={value}
        onChange={(v) => ed.updateField(f.key, v)}
        inputClass={classicInput(!!error)}
      />
    );
  } else {
    control = (
      <FieldInput
        field={f}
        monitorId={ed.monitorId ?? 0}
        draft={ed.draft}
        value={value}
        stored={stored}
        invalid={!!error}
        locked={isFieldLocked(f, can)}
        passwordHint={ed.passwordHint}
        inputClass={classicInput}
        buttonClass={classicButtonClass('default', 'sm')}
        onChange={(v: FieldValue) => ed.updateField(f.key, v)}
        onUpdate={ed.updateField}
        aspectLock={aspectLock}
      />
    );
  }

  const companion = f.companion;
  const diagnostic = f.diagnostic?.(ed.draft);
  const caution = cautionFor(f, ed.draft);
  const linksAllowed = !f.linksRequire || can(f.linksRequire.feature, f.linksRequire.level);
  const editId = editLinkId(value);
  const linkButton = 'px-2 py-0.5 text-sm rounded-sm border border-zinc-400 bg-zinc-100 hover:bg-zinc-200';
  const helpLink = f.helpLink && f.help
    ? <ClassicOptionHelp optionKey={f.helpLink} field={f.label} help={f.help} />
    : null;
  return (
    <>
    <li className={classicRow}>
      <span className={classicRowLabel}>
        {f.label}
        {!f.helpInNote && helpLink}
      </span>
      <div className="flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2 [&_textarea]:w-[32em] [&_textarea]:max-w-full">
          {control}
          {f.suffix && <span>{f.suffix}</span>}
          {companion && (
            <label className="inline-flex items-center gap-1">
              <FieldInput
                field={companion}
                monitorId={ed.monitorId ?? 0}
                draft={ed.draft}
                value={ed.draft[companion.key]}
                stored={ed.baseline[companion.key]}
                invalid={false}
                inputClass={classicInput}
                onChange={(v: FieldValue) => ed.updateField(companion.key, v)}
                onUpdate={ed.updateField}
              />
              {companion.label}
            </label>
          )}
          {f.note && <small className="text-zinc-500">{f.note}{f.helpInNote && helpLink}</small>}
          {caution && <span className="text-[#d9534f]">{caution}</span>}
          {f.editLink && linksAllowed && (editId == null ? (
            // Legacy #ControlEdit is disabled while Control Type is None.
            <button type="button" disabled className={clsx(linkButton, 'opacity-50 cursor-not-allowed')}>
              {f.editLink.label}
            </button>
          ) : (
            <Link to={f.editLink.to} search={{ id: editId }} className={linkButton}>
              {f.editLink.label}
            </Link>
          ))}
          {f.link && linksAllowed && (
            <Link to={f.link.to} className={linkButton}>
              {f.link.label}
            </Link>
          )}
        </div>
        {storedOnly(f, stored) && f.storedOnlyWarning && (
          <p className="mt-1 text-[#8a6d3b]">{f.storedOnlyWarning}</p>
        )}
        {diagnostic && <p className="mt-1 text-[#8a6d3b]">{diagnostic}</p>}
        {error && <p role="alert" className="mt-1 text-[#a94442]">{error}</p>}
        {f.help && !f.helpLink && <p className="mt-1 text-zinc-600">{f.help}</p>}
      </div>
    </li>
    {/* Legacy gives the lock a row of its own under Capture Resolution (monitor.php:1066). */}
    {f.kind === 'resolution' && (
      <li className={classicRow}>
        <span className={classicRowLabel}>{t('Preserve Aspect Ratio')}</span>
        <input
          type="checkbox"
          aria-label={t('Preserve Aspect Ratio')}
          checked={aspectLock.ratio != null}
          onChange={(e) => aspectLock.setRatio(e.target.checked ? aspectOf(ed.draft.width, ed.draft.height) : null)}
          className="h-4 w-4 accent-accent"
        />
      </li>
    )}
    </>
  );
}

/**
 * Legacy General → Groups: monitor.php:598's `class="chosen"` multi-select.
 * No `data-placeholder`, so Chosen shows its default text, and no
 * clear-all button (that one is Filter.php's `btn-term-remove-all`).
 */
function ClassicGroupsSelect({ value, onChange, label }: { value: number[]; onChange: (ids: number[]) => void; label: string }) {
  const q = useQuery({
    queryKey: ['groups', { page_size: 500 }],
    queryFn: () => listGroups({ page: 1, page_size: 500 }),
    staleTime: 60_000,
  });
  const { t } = useTranslation();
  // Group::get_dropdown_options: tree order, three non-breaking spaces per
  // level before a child's name (includes/Group.php:145).
  const groups = buildGroupTree(q.data?.items ?? []);
  return (
    <ClassicChosen
      label={label}
      placeholder={t('Select Some Options')}
      clearButton={false}
      options={groups.map(({ group: g, depth }) => ({ value: String(g.id), label: '\u00a0'.repeat(3 * depth) + g.name }))}
      value={value.map(String)}
      onChange={(next) => onChange(next.map(Number).sort((a, b) => a - b))}
      className="min-w-[16em]"
    />
  );
}

/** Legacy's Manufacturer row (`monitor.php:588-604`). */
function ClassicManufacturerSelect({ label, value, onChange, newName, onNewName }: {
  label: string; value: number | null; onChange: (id: number | null) => void;
  newName: string; onNewName: (name: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <ClassicCreatableChosen
      label={label}
      lookup={useManufacturerLookup()}
      value={value}
      onChange={onChange}
      name={newName}
      onNameChange={onNewName}
      newPlaceholder={t('enter new manufacturer name')}
      errorLabel={t('Could not load manufacturers.')}
    />
  );
}

/** Legacy's Model row (`monitor.php:605-630`), listed for the chosen manufacturer. */
function ClassicModelSelect({ label, manufacturerId, value, onChange, newName, onNewName }: {
  label: string; manufacturerId: number | null; value: number | null; onChange: (id: number | null) => void;
  newName: string; onNewName: (name: string) => void;
}) {
  const { t } = useTranslation();
  return (
    <ClassicCreatableChosen
      label={label}
      lookup={useModelLookup(manufacturerId)}
      value={value}
      onChange={onChange}
      name={newName}
      onNameChange={onNewName}
      newPlaceholder={t('enter new model name')}
      errorLabel={t('Could not load models.')}
    />
  );
}

/**
 * A `select.chosen` led by "Unknown" (the empty value), sorted by
 * lower(Name), with the text box legacy shows beside it while nothing is
 * chosen. As in legacy, Save creates a typed name (the editor hook holds
 * it); Enter or Add also creates it at once and chooses it.
 */
function ClassicCreatableChosen({ label, lookup, value, onChange, name, onNameChange, newPlaceholder, errorLabel }: {
  label: string;
  lookup: CreatableLookup;
  value: number | null;
  onChange: (id: number | null) => void;
  name: string;
  onNameChange: (name: string) => void;
  newPlaceholder: string;
  errorLabel: string;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const create = useMutation({
    mutationFn: (n: string) => lookup.create(n),
    onSuccess: (id) => {
      onChange(id);
      onNameChange('');
    },
    onError: toast.apiError,
  });
  const submit = () => {
    if (name.trim() && !create.isPending) create.mutate(name.trim());
  };
  const options = [...lookup.options].sort((a, b) => a.label.toLowerCase().localeCompare(b.label.toLowerCase()));
  return (
    <>
      <ClassicChosen
        mode="single"
        label={label}
        value={value == null ? '' : String(value)}
        onChange={(v) => onChange(v ? Number(v) : null)}
        options={[{ value: '', label: t('Unknown') }, ...options.map((o) => ({ value: String(o.id), label: o.label }))]}
        className="min-w-[16em]"
      />
      {value == null && (
        <>
          <input
            type="text"
            value={name}
            onChange={(e) => onNameChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={newPlaceholder}
            aria-label={newPlaceholder}
            autoComplete="off"
            className={classicInput(false)}
          />
          {name.trim() && (
            <ClassicButton size="sm" onClick={submit} disabled={create.isPending}>{t('Add')}</ClassicButton>
          )}
        </>
      )}
      {lookup.isError && <span className="text-[#a94442]">{errorLabel}</span>}
    </>
  );
}
