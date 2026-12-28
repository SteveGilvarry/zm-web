import { expect, it } from 'vitest';
import { makeZone } from '@/test/fixtures';
import { zoneRoles } from './zoneRoles';

it('sorts zones by what they mean to the detector', () => {
  const types = ['Active', 'Inclusive', 'Exclusive', 'Preclusive', 'Inactive', 'Privacy'] as const;
  const roles = zoneRoles(types.map((type, id) => makeZone({ id, name: type, type })));
  expect(Object.fromEntries(Object.entries(roles).map(([role, zones]) => [role, zones.map((z: { name: string }) => z.name)]))).toEqual({
    looksIn: ['Active', 'Inclusive', 'Exclusive'], ignores: ['Inactive'], cancels: ['Preclusive'], hides: ['Privacy'],
  });
});
