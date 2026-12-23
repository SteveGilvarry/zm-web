import {
  AppWindow, BellRing, Calendar, CircleHelp, Clapperboard, Cpu, Filter, Globe, House, Info, LayoutDashboard, Link,
  Map as MapIcon, Menu, MonitorSmartphone, OctagonAlert, Search, Settings, Shield, Star, Tv, Users, Video,
  type LucideIcon,
} from 'lucide-react';

/**
 * Material icon name → the drawing this app has for it: every default menu
 * icon (`MenuItem::$defaultIcons`) and the names people are likely to pick.
 * No Material font ships here, so any other name is shown as text.
 */
const GLYPHS: Readonly<Record<string, LucideIcon>> = {
  dashboard: LayoutDashboard,
  live_tv: Tv,
  movie: Clapperboard,
  event: Calendar,
  settings: Settings,
  notification_important: BellRing,
  devices_other: MonitorSmartphone,
  memory: Cpu,
  group: Users,
  filter_alt: Filter,
  preview: AppWindow,
  report: OctagonAlert,
  shield: Shield,
  language: Globe,
  menu: Menu,
  help: CircleHelp,
  home: House,
  info: Info,
  link: Link,
  map: MapIcon,
  search: Search,
  star: Star,
  videocam: Video,
};

/** The preview in the Menu tab's Icon cell (`.menuIconPreview`), 24 px as there. */
export function MenuIcon({ type, icon }: { type: string; icon: string }) {
  if (type === 'none' || !icon) return null;
  if (type === 'image') return <img src={icon} alt="" className="w-6 h-6 object-contain" />;
  const Glyph = type === 'material' ? GLYPHS[icon] : undefined;
  if (Glyph) return <Glyph size={24} aria-hidden data-icon={icon} />;
  return <code className="text-xs text-zinc-600">{icon}</code>;
}
