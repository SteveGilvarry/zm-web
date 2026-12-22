import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link, useNavigate, useRouterState } from '@tanstack/react-router';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard, Monitor, Video, LayoutGrid, Film, RefreshCcw, Settings, Shield, HardDrive, Users, UsersRound, ScrollText, Filter as FilterIcon, FileText, ShieldCheck, Power, KeyRound, Brain, LogOut, ChevronLeft, ChevronRight, X, List, Link2, Globe, BookOpen, LifeBuoy,
} from 'lucide-react';
import { clsx } from 'clsx';
import { useAuthStore } from '@/stores/auth';
import { useUiStore } from '@/stores/ui';
import { logout as apiLogout } from '@/api/auth';
import { usePerms } from '@/features/auth/usePerms';
import { ChangePasswordDialog } from '@/features/auth/ChangePasswordDialog';
import { AccountDialog } from './AccountDialog';
import { useCurrentUsername } from '@/features/auth/useMe';
import { canSeeNav } from '@/features/nav/navPerms';
import { useLogState, type LogState } from '@/features/logs/useLogState';
import { useSystemMenu, type SystemMenuEntry } from '@/features/nav/useSystemMenu';
import { isMenuReordered, menuLinks, orderAcrossGroups, orderByMenu } from '@/features/nav/menuOrder';
import { HELP_LINKS, homeAboutOn } from '@/features/nav/helpLinks';
import { useZmConfig, useZmConfigTable } from '@/features/config/useZmConfig';
import { Button } from '@/components/common/Button';

interface NavItem {
  label: string;
  icon: React.ReactNode;
  path: string;
  badge?: number;
  /** A state mark beside the label: the Log item's `logState()`. */
  state?: 'warn' | 'danger';
  /** Accessible text for `state`. */
  stateLabel?: string;
  /** The `MenuItems` row (Options → Menu) that orders, hides and relabels it. */
  menuKey?: string;
  /** Leaves the dashboard: opens in a new tab. */
  external?: boolean;
}

interface NavSection {
  /** Omitted for the first section, which needs no label. */
  heading?: string;
  items: NavItem[];
}

/**
 * Nav labels are built inside a hook so `t()` sees literal keys.
 *
 * Sixteen equally-weighted links is a directory, not navigation. They are
 * grouped by what an operator came to do — watch something live, look into
 * something that happened, change how the system runs — with the console
 * standing alone above them because it is where everyone starts.
 *
 * Entries legacy puts on its navbar carry their `MenuItems` key: the
 * operator's menu orders them, hides them and relabels them. With the menu in
 * its default order they stay in these groups (`orderByMenu`), listed so that
 * nothing moves when that menu arrives. Once an operator has put the menu in
 * an order of their own, the groups cannot hold it, so those entries become
 * one list in exactly that order (`orderAcrossGroups`). Pages
 * legacy keeps off the navbar (Monitors, Storage, Users, Roles, Menu…) have
 * no row and always show, which keeps Settings → Menu one click away for
 * an admin who hid Options. A hidden entry's page stays reachable by URL,
 * as in legacy.
 */
function useNavSections(logState: LogState, entries: SystemMenuEntry[] | null, homeAbout: boolean): NavSection[] {
  const { t } = useTranslation();
  // Legacy colours its Log item by `logState()`; here a small state mark,
  // since a green "nothing wrong" would be decoration (docs/DESIGN.md).
  const logMark: Pick<NavItem, 'state' | 'stateLabel'> =
    logState === 'alarm' ? { state: 'danger', stateLabel: t('Log has errors') }
      : logState === 'alert' ? { state: 'warn', stateLabel: t('Log has warnings') }
        : {};
  const helpLabel: Record<string, string> = {
    ZoneMinder: t('ZoneMinder'),
    Documentation: t('Documentation'),
    Support: t('Support'),
  };
  const helpIcon: Record<string, React.ReactNode> = {
    ZoneMinder: <Globe size={16} />,
    Documentation: <BookOpen size={16} />,
    Support: <LifeBuoy size={16} />,
  };
  const sections: NavSection[] = [
    {
      items: [
        { label: t('Console'), icon: <LayoutDashboard size={16} />, path: '/', menuKey: 'Console' },
      ],
    },
    {
      heading: t('Watch'),
      items: [
        { label: t('Monitors'), icon: <Monitor size={16} />, path: '/monitors' },
        { label: t('Cycle'), icon: <RefreshCcw size={16} />, path: '/cycle', menuKey: 'Watch' },
        { label: t('Montage'), icon: <LayoutGrid size={16} />, path: '/montage', menuKey: 'Montage' },
        { label: t('Review'), icon: <Film size={16} />, path: '/montagereview', menuKey: 'MontageReview' },
      ],
    },
    {
      heading: t('Investigate'),
      items: [
        { label: t('Events'), icon: <Video size={16} />, path: '/events', menuKey: 'Events' },
        { label: t('Log'), icon: <ScrollText size={16} />, path: '/logs', menuKey: 'Log', ...logMark },
        { label: t('Reports'), icon: <FileText size={16} />, path: '/reports', menuKey: 'Reports' },
        { label: t('Audit'), icon: <ShieldCheck size={16} />, path: '/audit', menuKey: 'ReportEventAudit' },
      ],
    },
    {
      heading: t('Configure'),
      items: [
        { label: t('Settings'), icon: <Settings size={16} />, path: '/settings', menuKey: 'Options' },
        { label: t('Groups'), icon: <UsersRound size={16} />, path: '/groups', menuKey: 'Groups' },
        { label: t('Filters'), icon: <FilterIcon size={16} />, path: '/filters', menuKey: 'Filters' },
        { label: t('Storage'), icon: <HardDrive size={16} />, path: '/settings/storage' },
        { label: t('Users'), icon: <Users size={16} />, path: '/settings/users' },
        { label: t('Roles'), icon: <ShieldCheck size={16} />, path: '/settings/roles' },
        { label: t('Encoder Templates'), icon: <Film size={16} />, path: '/settings/encoder-templates' },
        { label: t('Menu'), icon: <List size={16} />, path: '/settings/menu' },
        { label: t('Servers'), icon: <Shield size={16} />, path: '/settings/servers' },
        { label: t('API Access'), icon: <KeyRound size={16} />, path: '/settings/api-tokens' },
        { label: t('AI'), icon: <Brain size={16} />, path: '/settings/ai/datasets' },
        { label: t('Run State'), icon: <Power size={16} />, path: '/settings/state' },
      ],
    },
  ];
  // Rows the operator added.
  const links = new Map<string, NavItem>(menuLinks(entries).map((e) => [e.key, {
    label: e.label, icon: <Link2 size={16} />, path: e.link!, external: e.external,
  }]));
  const reordered = isMenuReordered(entries);
  const ordered = reordered
    ? orderAcrossGroups(sections, entries, links, '/monitors')
    : sections.map((section) => ({ ...section, items: orderByMenu(section.items, entries) }));
  // Then legacy's help links (`ZM_HOME_ABOUT`, under the sidebar's "Other"
  // heading in legacy too).
  const other: NavItem[] = [
    ...(reordered ? [] : links.values()),
    ...(homeAbout
      ? HELP_LINKS.map((l) => ({ label: helpLabel[l.label], icon: helpIcon[l.label], path: l.href, external: true }))
      : []),
  ];
  return other.length > 0 ? [...ordered, { heading: t('Other'), items: other }] : ordered;
}

/** Settings paths are prefix-matched; everything else is exact. */
function isActivePath(itemPath: string, currentPath: string): boolean {
  if (itemPath === '/settings') {
    return currentPath === '/settings' || currentPath === '/settings/';
  }
  if (itemPath.startsWith('/settings/')) return currentPath.startsWith(itemPath);
  return currentPath === itemPath;
}

const DESKTOP_QUERY = '(min-width: 1024px)';

/** Tailwind's `lg` breakpoint, as state: the drawer only exists below it. */
function useIsDesktop(): boolean {
  return useSyncExternalStore(
    (cb) => {
      const mq = window.matchMedia(DESKTOP_QUERY);
      mq.addEventListener('change', cb);
      return () => mq.removeEventListener('change', cb);
    },
    () => window.matchMedia(DESKTOP_QUERY).matches,
    () => true,
  );
}

interface SidebarProps {
  /** Drawer state below `lg`; ignored on desktop. */
  mobileOpen?: boolean;
  onMobileClose?: () => void;
}

export function Sidebar({ mobileOpen = false, onMobileClose }: SidebarProps) {
  const { t } = useTranslation();
  const { sidebarCollapsed, toggleSidebar } = useUiStore();
  const isDesktop = useIsDesktop();
  // The drawer always shows labels; collapse is a desktop-only state.
  const collapsed = isDesktop && sidebarCollapsed;
  const router = useRouterState();
  const navigate = useNavigate();
  const currentPath = router.location.pathname;
  const { clearAuth } = useAuthStore();
  const username = useCurrentUsername();
  const { perms } = usePerms();
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  // Legacy lets a user edit their own account only with this on.
  const selfEdit = useZmConfig('ZM_USER_SELF_EDIT', false);
  const logState = useLogState(canSeeNav(perms, '/logs'));
  const { entries } = useSystemMenu();
  const { data: configs } = useZmConfigTable();
  const sections = useNavSections(logState, entries, homeAboutOn(configs));
  const asideRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  // Drawer a11y: Escape closes; focus moves in on open and back out on close.
  const drawerActive = mobileOpen && !isDesktop;
  useEffect(() => {
    if (!drawerActive) return;
    const opener = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onMobileClose?.();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      opener?.focus?.();
    };
  }, [drawerActive, onMobileClose]);
  // Legacy canView() rules: hide what the user cannot open. A section with
  // nothing left in it disappears, heading and all.
  const visibleSections = sections
    .map((section) => ({ ...section, items: section.items.filter((i) => i.external || canSeeNav(perms, i.path)) }))
    .filter((section) => section.items.length > 0);

  const handleLogout = async () => {
    // Tell the backend first (best effort — a dead backend must not trap
    // the operator in a logged-in UI), then drop local state and navigate.
    await apiLogout().catch(() => undefined);
    clearAuth();
    void navigate({ to: '/login' });
  };

  return (
    <aside
      id="app-sidebar"
      ref={asideRef}
      aria-label={t('Sidebar')}
      aria-hidden={!isDesktop && !mobileOpen ? true : undefined}
      className={clsx(
        'fixed start-0 top-0 z-40 h-screen flex flex-col',
        'bg-surface border-e border-border-subtle',
        'transition-[transform,width] duration-300 ease-out-expo',
        collapsed ? 'w-16' : 'w-56',
        // Off-canvas below lg; always in place from lg up.
        mobileOpen ? 'translate-x-0' : '-translate-x-full rtl:translate-x-full',
        'lg:translate-x-0 lg:rtl:translate-x-0',
      )}
    >
      {/* Logo */}
      <div className="h-12 flex items-center justify-between px-4 border-b border-border-subtle">
        {!collapsed && (
          <div className="flex items-center gap-2">
            <Shield className="text-fg-dim" size={20} aria-hidden />
            {/* The operator's system is ZoneMinder; the project's own name
                (zm-web) belongs in the login footer, not in their chrome. */}
            <span className="font-semibold text-fg tracking-tight">ZoneMinder</span>
          </div>
        )}
        {collapsed && <Shield className="text-fg-dim mx-auto" size={20} aria-hidden />}
        {onMobileClose && (
          <Button
            ref={closeRef}
            variant="ghost"
            size="sm"
            icon
            onClick={onMobileClose}
            aria-label={t('Close menu')}
            className="lg:hidden"
          >
            <X size={18} aria-hidden />
          </Button>
        )}
      </div>

      {/* Collapse toggle: desktop only. The Button's own display class beats
          `hidden`, so the drawer leaves it out of the tree instead. */}
      {isDesktop && (
      <Button
        variant="secondary"
        size="sm"
        icon
        onClick={toggleSidebar}
        aria-label={collapsed ? t('Expand sidebar') : t('Collapse sidebar')}
        aria-expanded={!collapsed}
        className={clsx(
          'absolute -end-3 top-20 z-50',
          'w-6 h-6 p-0 rounded-full border-border hover:bg-surface-3',
        )}
      >
        {collapsed
          ? <ChevronRight size={14} className="rtl:-scale-x-100" aria-hidden />
          : <ChevronLeft size={14} className="rtl:-scale-x-100" aria-hidden />}
      </Button>
      )}

      {/* Main navigation */}
      <nav aria-label={t('Main')} className="flex-1 px-2 py-3 overflow-y-auto">
        {visibleSections.map((section, i) => (
          <div key={section.heading ?? 'primary'} className={clsx(i > 0 && 'mt-4')}>
            {section.heading && !collapsed && (
              <h2 className="px-3 pb-1 text-xs text-fg-faint">{section.heading}</h2>
            )}
            {section.heading && collapsed && (
              <div className="mx-2 mb-2 border-t border-border-subtle" aria-hidden />
            )}
            <ul className="space-y-0.5">
              {section.items.map((item) => (
                <li key={`${item.path}:${item.label}`}>
                  <NavLink
                    item={item}
                    isActive={isActivePath(item.path, currentPath)}
                    collapsed={collapsed}
                  />
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>

      {/* User section */}
      <div className="p-2 border-t border-border-subtle">
        <div
          className={clsx(
            'flex items-center gap-3 px-3 py-2 rounded-lg',
            'bg-surface-2/50'
          )}
        >
          {/* Opens the account sheet: who is signed in, change password and
              log out. */}
          <button
            type="button"
            onClick={() => setAccountOpen(true)}
            className="flex min-w-0 flex-1 items-center gap-3 rounded-md text-start hover:bg-surface-2"
          >
            {/* The name must contain the visible text (WCAG 2.5.3), so the
                label is a hidden prefix to the username, not an aria-label. */}
            <span className="sr-only">{t('Account')}</span>{' '}
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-accent/20">
              <span className="text-sm font-medium text-accent" aria-hidden>
                {username?.charAt(0).toUpperCase() || '?'}
              </span>
            </span>
            {!collapsed && (
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium text-fg">
                  {username || t('Unknown')}
                </span>
              </span>
            )}
          </button>
          {selfEdit && (
            <Button
              variant="ghost"
              size="sm"
              icon
              onClick={() => setPasswordOpen(true)}
              className="hover:text-accent hover:bg-accent/10"
              title={t('Change password')}
              aria-label={t('Change password')}
            >
              <KeyRound size={16} aria-hidden />
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            icon
            onClick={handleLogout}
            className="hover:text-danger hover:bg-danger/10"
            title={t('Log out')}
            aria-label={t('Log out')}
          >
            <LogOut size={16} className="rtl:-scale-x-100" aria-hidden />
          </Button>
        </div>
      </div>

      <ChangePasswordDialog isOpen={passwordOpen} onClose={() => setPasswordOpen(false)} />
      <AccountDialog
        isOpen={accountOpen}
        onClose={() => setAccountOpen(false)}
        username={username}
        onChangePassword={selfEdit ? () => { setAccountOpen(false); setPasswordOpen(true); } : undefined}
        onLogout={() => { setAccountOpen(false); void handleLogout(); }}
      />
    </aside>
  );
}

function NavLink({
  item,
  isActive,
  collapsed,
}: {
  item: NavItem;
  isActive: boolean;
  collapsed: boolean;
}) {
  const className = clsx(
    'flex items-center gap-2.5 px-3 py-1.5 rounded',
    'transition-colors duration-fast',
    'group relative',
    isActive
      ? 'bg-accent/10 text-accent'
      : 'text-fg-muted hover:text-fg hover:bg-surface-2'
  );
  const body = (
    <>
      {/* Active indicator */}
      {isActive && (
        <div className="absolute start-0 top-1/2 -translate-y-1/2 w-0.5 h-5 bg-accent rounded-e" />
      )}

      <span
        className={clsx(
          'flex-shrink-0',
          isActive ? 'text-accent' : 'text-fg-dim group-hover:text-fg-muted'
        )}
      >
        {item.icon}
      </span>

      {!collapsed && (
        <span className="text-sm">{item.label}</span>
      )}

      {item.state && (
        <span
          role="img"
          aria-label={item.stateLabel}
          title={item.stateLabel}
          data-testid={`nav-state-${item.path}`}
          className={clsx(
            'w-1.5 h-1.5 rounded-full shrink-0',
            item.state === 'danger' ? 'bg-danger' : 'bg-warn',
            collapsed ? 'absolute top-1.5 end-2' : 'ms-auto',
          )}
        />
      )}

      {!collapsed && item.badge !== undefined && item.badge > 0 && (
        <span className="ms-auto px-2 py-0.5 text-label font-mono bg-danger/20 text-danger rounded">
          {item.badge}
        </span>
      )}

      {/* Tooltip for collapsed state */}
      {collapsed && (
        <div
          role="tooltip"
          className={clsx(
            'absolute start-full ms-2 px-2 py-1 rounded',
            'bg-surface-3 text-fg text-sm font-medium',
            'opacity-0 invisible group-hover:opacity-100 group-hover:visible',
            'transition-all duration-fast',
            'whitespace-nowrap z-50',
            'shadow-elevated'
          )}
        >
          {item.label}
        </div>
      )}
    </>
  );
  if (item.external) {
    return (
      <a href={item.path} target="_blank" rel="noopener noreferrer" className={className}>
        {body}
      </a>
    );
  }
  return (
    <Link to={item.path} aria-current={isActive ? 'page' : undefined} className={className}>
      {body}
    </Link>
  );
}
