import { describe, expect, it } from 'vitest';
import i18next from '@/i18n';
import {
  checkSettings, errorAt, errorsFromDetails, offeredSettings, parseList, settingLabel, withSetting, type SettingSchema,
} from './pluginSchema';

const t = i18next.t;

describe('offeredSettings', () => {
  const schema: SettingSchema = {
    properties: {
      group: { type: 'object', properties: {} }, a: { type: 'string' }, mine: { 'x-server': true }, old: { deprecated: true },
    },
  };
  it("leaves out zm-api's own and puts groups last", () => {
    expect(offeredSettings(schema, {}).map(([k]) => k)).toEqual(['a', 'group']);
  });
  it('keeps a deprecated setting while it is set, so it can be taken out', () => {
    expect(offeredSettings(schema, { old: 1 }).map(([k]) => k)).toEqual(['a', 'old', 'group']);
  });
  it('offers only what it is told to', () => {
    expect(offeredSettings(schema, {}, new Set(['a'])).map(([k]) => k)).toEqual(['a']);
  });
});

it('names a setting without a title after its key', () => {
  expect(settingLabel('min_track_hits', {})).toBe('Min track hits');
  expect(settingLabel('hw', { title: 'Hardware' })).toBe('Hardware');
});

it('takes out a setting that is unset or left empty, and keeps an empty list', () => {
  expect(withSetting({ a: 1, b: 2 }, 'a', undefined)).toEqual({ b: 2 });
  expect(withSetting({ motion: { x: 1 } }, 'motion', {})).toEqual({});
  expect(withSetting({}, 'classes', [])).toEqual({ classes: [] });
});

it('keeps what is not a number for the check to refuse', () => {
  expect(parseList('1, 2,', { type: 'integer' })).toEqual([1, 2]);
  expect(parseList('1, x', { type: 'integer' })).toEqual([1, 'x']);
  expect(parseList('dog, 7', { type: 'string' })).toEqual(['dog', '7']);
});

describe('checkSettings', () => {
  const schema: SettingSchema = {
    properties: {
      n: { type: 'number', minimum: 0, maximum: 1 },
      size: { type: 'integer', exclusiveMinimum: 0 },
      below: { type: 'number', exclusiveMaximum: 5 },
      one: { type: 'array', maxItems: 1, items: { type: 'integer', minimum: 0 } },
      two: { type: 'array', minItems: 2 },
      motion: { type: 'object', properties: { cells: { type: 'integer', minimum: 0 } } },
    },
  };
  it.each([
    [{ n: -1 }, 'n', 'Must be 0 or more.'],
    [{ n: 2 }, 'n', 'Must be 1 or less.'],
    [{ n: Number.NaN }, 'n', 'Enter a number.'],
    [{ size: 0 }, 'size', 'Must be more than 0.'],
    [{ size: 1.5 }, 'size', 'Enter a whole number.'],
    [{ below: 5 }, 'below', 'Must be less than 5.'],
    [{ one: [1, 2] }, 'one', 'Takes at most 1.'],
    [{ two: [1] }, 'two', 'Needs at least 2.'],
    [{ one: ['x'] }, 'one[0]', 'Enter a number.'],
    [{ motion: { cells: -1 } }, 'motion.cells', 'Must be 0 or more.'],
  ])('refuses %j', (value, path, message) => {
    expect(checkSettings(schema, value, t)).toEqual({ [path]: message });
  });
  it('passes what fits, and what it does not know', () => {
    expect(checkSettings(schema, { n: 0.5, size: 640, one: [0], motion: { cells: 4 }, later: 'x' }, t)).toEqual({});
  });
});

it("finds a setting's error, or one inside it", () => {
  const errors = errorsFromDetails([{ path: 'motion.min_cells', message: 'too low' }, { path: 'list[1]', message: 'bad' }, { path: '', message: 'x' }, 'junk']);
  expect(errors).toEqual({ 'motion.min_cells': 'too low', 'list[1]': 'bad' });
  expect(errorAt(errors, 'motion')).toBe('too low');
  expect(errorAt(errors, 'list')).toBe('bad');
  expect(errorAt(errors, 'mot')).toBeUndefined();
  expect(errorsFromDetails(undefined)).toEqual({});
});
