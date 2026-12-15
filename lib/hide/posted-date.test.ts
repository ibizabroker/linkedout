import { describe, expect, test } from 'bun:test';
import {
  DAY_MS,
  HOUR_MS,
  offPosted,
  parsePostedDocument,
  parseStoredPosted,
  plausibleListingTime,
  postedLabel,
  postedDayPreset,
  postedHourPreset,
  postedTooLongAgo,
  relativeAgeMs,
  serializePosted,
} from './posted-date.ts';

const NOW = 1_800_000_000_000;
const week = { enabled: true, hours: 168 };

describe('postedTooLongAgo', () => {
  test('an hour period hides a job posted just over that many hours ago', () => {
    const six = { enabled: true, hours: 6 };
    expect(postedTooLongAgo(NOW - 6 * HOUR_MS - 1, six, NOW)).toBe(true);
    expect(postedTooLongAgo(NOW - 6 * HOUR_MS, six, NOW)).toBe(false);
  });

  test('hides only jobs strictly older than the period', () => {
    expect(postedTooLongAgo(NOW - 7 * DAY_MS - 1, week, NOW)).toBe(true);
    expect(postedTooLongAgo(NOW - 7 * DAY_MS, week, NOW)).toBe(false);
    expect(postedTooLongAgo(NOW - DAY_MS, week, NOW)).toBe(false);
  });

  test('an unknown posting time stays visible', () => {
    expect(postedTooLongAgo(undefined, week, NOW)).toBe(false);
  });

  test('a disabled limit hides nothing', () => {
    expect(postedTooLongAgo(NOW - 400 * DAY_MS, { enabled: false, hours: 168 }, NOW)).toBe(false);
  });

  test('a time ahead of the clock counts as new, not as an error', () => {
    expect(postedTooLongAgo(NOW + 3 * DAY_MS, week, NOW)).toBe(false);
  });
});

describe('stored posted limit', () => {
  test('nothing stored is off at one week', () => {
    expect(parseStoredPosted(undefined)).toEqual({ status: 'ready', limit: offPosted() });
    expect(offPosted()).toEqual({ enabled: false, hours: 168 });
  });

  test('a valid document round-trips', () => {
    const limit = { enabled: true, hours: 336 };
    expect(parsePostedDocument(serializePosted(limit))).toEqual(limit);
    expect(parseStoredPosted(serializePosted(limit))).toEqual({ status: 'ready', limit });
  });

  test('anything unreadable is reported as unreadable', () => {
    for (const raw of [
      null,
      'text',
      [],
      { version: 2, enabled: true, hours: 168 },
      { version: 1, enabled: 'yes', hours: 168 },
      { version: 1, enabled: true, hours: 0 },
      { version: 1, enabled: true, hours: 1.5 },
      { version: 1, enabled: true, hours: 365 * 24 + 1 },
      { version: 1, enabled: true, days: 7 },
      { version: 1, enabled: true },
    ]) {
      expect(parseStoredPosted(raw)).toEqual({ status: 'unreadable' });
    }
  });
});

describe('presets', () => {
  test('a period of a day or less selects 1 day and the nearest hour preset', () => {
    expect(postedDayPreset(6)).toBe(24);
    expect(postedHourPreset(6)).toBe(6);
    expect(postedHourPreset(24)).toBe(24);
    expect(postedHourPreset(5)).toBe(6);
  });

  test('a longer period selects the nearest day preset and no hour preset', () => {
    expect(postedDayPreset(120)).toBe(120);
    expect(postedDayPreset(200)).toBe(168);
    expect(postedDayPreset(365 * 24)).toBe(720);
    expect(postedHourPreset(72)).toBeUndefined();
  });

  test('labels say what the period means', () => {
    expect(postedLabel(1)).toBe('1 hour');
    expect(postedLabel(6)).toBe('6 hours');
    expect(postedLabel(24)).toBe('1 day');
    expect(postedLabel(72)).toBe('3 days');
    expect(postedLabel(120)).toBe('5 days');
    expect(postedLabel(168)).toBe('1 week');
    expect(postedLabel(336)).toBe('2 weeks');
    expect(postedLabel(720)).toBe('1 month');
  });
});

describe('plausibleListingTime', () => {
  test('keeps millisecond times and drops seconds, zero and junk', () => {
    expect(plausibleListingTime(1_794_264_110_000)).toBe(1_794_264_110_000);
    expect(plausibleListingTime(1_794_264_110)).toBeUndefined();
    expect(plausibleListingTime(0)).toBeUndefined();
    expect(plausibleListingTime(Number.NaN)).toBeUndefined();
    expect(plausibleListingTime('1794264110000')).toBeUndefined();
  });
});

describe('relativeAgeMs', () => {
  test('reads each unit', () => {
    expect(relativeAgeMs('5 minutes ago')).toBe(5 * 60 * 1000);
    expect(relativeAgeMs('1 hour ago')).toBe(60 * 60 * 1000);
    expect(relativeAgeMs('2 days ago')).toBe(2 * DAY_MS);
    expect(relativeAgeMs('3 weeks ago')).toBe(21 * DAY_MS);
    expect(relativeAgeMs('1 month ago')).toBe(30 * DAY_MS);
    expect(relativeAgeMs('1 year ago')).toBe(365 * DAY_MS);
  });

  test('other text is unknown', () => {
    expect(relativeAgeMs('Reposted 2 days ago')).toBeUndefined();
    expect(relativeAgeMs('Just now')).toBeUndefined();
    expect(relativeAgeMs('Applied 2 months ago')).toBeUndefined();
  });
});
