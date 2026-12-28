import type { Zone } from '@/api/zones';

/** What each of a monitor's zones means to zm-next's detector. */
export interface ZoneRoles {
  /** Things count here. With none, the whole picture counts. */
  looksIn: Zone[];
  /** What is centred here is dropped. */
  ignores: Zone[];
  /** Movement here drops the whole picture. */
  cancels: Zone[];
  /** Blacked out. */
  hides: Zone[];
}

const ROLE: Record<string, keyof ZoneRoles> = {
  Active: 'looksIn', Inclusive: 'looksIn', Exclusive: 'looksIn', Inactive: 'ignores', Preclusive: 'cancels', Privacy: 'hides',
};

export function zoneRoles(zones: Zone[]): ZoneRoles {
  const roles: ZoneRoles = { looksIn: [], ignores: [], cancels: [], hides: [] };
  for (const zone of zones) if (ROLE[zone.type]) roles[ROLE[zone.type]].push(zone);
  return roles;
}
