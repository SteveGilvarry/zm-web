import { describe, expect, it } from 'vitest';
import type { Group } from '@/api/groups';
import { monitorIdsByGroup } from './members';

const g = (id: number, parent_id: number | null) => ({ id, name: `g${id}`, parent_id }) as Group;

describe('monitorIdsByGroup', () => {
  it('counts the monitors of every group below, each once', () => {
    const map = monitorIdsByGroup(
      [g(1, null), g(2, 1), g(3, 2), g(4, null)],
      [
        { group_id: 1, monitor_id: 10 },
        { group_id: 2, monitor_id: 11 },
        { group_id: 3, monitor_id: 10 },
        { group_id: 3, monitor_id: 12 },
      ],
    );
    expect(map.get(1)).toEqual([10, 11, 12]);
    expect(map.get(2)).toEqual([11, 10, 12]);
    expect(map.get(3)).toEqual([10, 12]);
    expect(map.get(4)).toEqual([]);
  });
});
