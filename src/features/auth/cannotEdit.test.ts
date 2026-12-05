import { describe, expect, it } from 'vitest';
import i18n from '@/i18n';
import { cannotEditReason } from './cannotEdit';

describe('cannotEditReason', () => {
  it('puts the control title before the legacy suffix', () => {
    expect(cannotEditReason(i18n.t, 'Force Alarm', 'Monitors'))
      .toBe('Force Alarm: disabled because cannot edit Monitors');
  });
});
