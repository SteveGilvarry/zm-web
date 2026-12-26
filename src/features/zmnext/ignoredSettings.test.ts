import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useClassicMonitorTabs } from '@/features/monitors/editor/classicFields';
import { TABS } from '@/features/monitors/editor/fields';
import { ZONE_SETTING_FIELDS } from '@/features/zones/zoneSettings';
import { ZMNEXT_IGNORED_FIELDS, ZMNEXT_IGNORED_ZONE_FIELDS, withoutFields } from './ignoredSettings';

const keys = (tabs: typeof TABS) =>
  Object.fromEntries(tabs.map((tab) => [tab.id, [...new Set(tab.fields.filter((f) => f.kind !== 'group').map((f) => f.key))]]));

const classicTabs = () => renderHook(() => useClassicMonitorTabs()).result.current;

describe('settings zm-next ignores', () => {
  it('names only fields an editor has', () => {
    const known = new Set([...Object.values(keys(TABS)), ...Object.values(keys(classicTabs()))].flat());
    expect([...ZMNEXT_IGNORED_FIELDS].filter((k) => !known.has(k))).toEqual([]);
  });

  // A new editor field lands here: decide whether zm-next uses it.
  it('leaves these', () => {
    expect(keys(withoutFields(TABS, ZMNEXT_IGNORED_FIELDS))).toEqual({
      general: ['deleted', 'name', 'notes', 'device_class', 'type', 'importance', 'manufacturer_id', 'model_id', 'server_id', 'refresh'],
      source: ['capturing', 'path', 'second_path', 'user', 'pass', 'width', 'height', 'orientation'],
      analysis: ['analysing'],
      recording: ['recording', 'storage_id'],
      viewing: ['default_player', 'what_display', 'default_rate', 'default_scale', 'default_codec'],
      onvif: ['onvif_url', 'onvif_username', 'onvif_password', 'onvif_event_listener', 'onvif_event_tags', 'onvif_events_path'],
      control: ['controllable', 'control_id', 'control_device', 'control_address', 'auto_stop_timeout'],
      actions: [],
      misc: ['web_colour', 'latitude', 'longitude'],
    });
  });

  it('leaves these in classic, under no empty heading', () => {
    const left = withoutFields(classicTabs(), ZMNEXT_IGNORED_FIELDS);
    expect(keys(left)).toEqual({
      general: ['deleted', 'name', 'notes', 'device_class', 'manufacturer_id', 'model_id', 'server_id', 'type', '_groups'],
      source: ['capturing', 'user', 'pass', 'path', 'width', 'height', 'refresh', 'second_path', 'orientation'],
      analysis: ['analysing'],
      recording: ['recording', 'storage_id'],
      viewing: ['what_display', 'default_player', 'default_rate', 'default_scale', 'default_codec'],
      onvif: ['onvif_url', 'onvif_events_path', 'onvif_username', 'onvif_password', 'onvif_event_listener', 'onvif_event_tags'],
      control: ['controllable', 'control_id', 'control_device', 'control_address', 'auto_stop_timeout'],
      actions: [],
      misc: ['web_colour', 'importance'],
      zones: [],
    });
    expect(left.flatMap((tab) => tab.fields).filter((f) => f.kind === 'group').map((f) => f.key)).toEqual(['_motion']);
  });

  it('changes nothing when nothing is ignored', () => {
    expect(withoutFields(TABS, new Set())).toBe(TABS);
  });

  it('leaves a zone its minimum pixel threshold', () => {
    expect(ZONE_SETTING_FIELDS.filter((f) => !ZMNEXT_IGNORED_ZONE_FIELDS.has(f))).toEqual(['min_pixel_threshold']);
  });
});
