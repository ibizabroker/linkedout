import { describe, expect, test } from 'bun:test';
import {
  DAY_MS,
  nearestPostedStop,
  offPosted,
  parsePostedDocument,
  parseStoredPosted,
  plausibleListingTime,
  postedLabel,
  postedStopIndex,
  postedTooLongAgo,
  relativeAgeMs,
  serializePosted,
} from './posted-date.ts';

const NOW = 1_800_000_000_000;
const week = { enabled: true, days: 7 };

describe('postedTooLongAgo', () => {
  test('hides only jobs strictly older than the period', () => {
    expect(postedTooLongAgo(NOW - 7 * DAY_MS - 1, week, NOW)).toBe(true);
    expect(postedTooLongAgo(NOW - 7 * DAY_MS, week, NOW)).toBe(false);
    expect(postedTooLongAgo(NOW - DAY_MS, week, NOW)).toBe(false);
  });

  test('an unknown posting time stays visible', () => {
    expect(postedTooLongAgo(undefined, week, NOW)).toBe(false);
  });

  test('a disabled limit hides nothing', () => {
    expect(postedTooLongAgo(NOW - 400 * DAY_MS, { enabled: false, days: 7 }, NOW)).toBe(false);
  });

  test('a time ahead of the clock counts as new, not as an error', () => {
    expect(postedTooLongAgo(NOW + 3 * DAY_MS, week, NOW)).toBe(false);
  });
});

describe('stored posted limit', () => {
  test('nothing stored is off at one week', () => {
    expect(parseStoredPosted(undefined)).toEqual({ status: 'ready', limit: offPosted() });
    expect(offPosted()).toEqual({ enabled: false, days: 7 });
  });

  test('a valid document round-trips', () => {
    const limit = { enabled: true, days: 14 };
    expect(parsePostedDocument(serializePosted(limit))).toEqual(limit);
    expect(parseStoredPosted(serializePosted(limit))).toEqual({ status: 'ready', limit });
  });

  test('anything unreadable is reported as unreadable', () => {
    for (const raw of [
      null,
      'text',
      [],
      { version: 2, enabled: true, days: 7 },
      { version: 1, enabled: 'yes', days: 7 },
      { version: 1, enabled: true, days: 0 },
      { version: 1, enabled: true, days: 3.5 },
      { version: 1, enabled: true, days: 366 },
      { version: 1, enabled: true },
    ]) {
      expect(parseStoredPosted(raw)).toEqual({ status: 'unreadable' });
    }
  });
});

describe('stops', () => {
  test('a stored value between stops snaps to the nearest stop', () => {
    expect(nearestPostedStop(5)).toBe(3);
    expect(nearestPostedStop(10)).toBe(7);
    expect(nearestPostedStop(365)).toBe(30);
    expect(postedStopIndex(14)).toBe(3);
  });

  test('labels say what the period means', () => {
    expect(postedLabel(1)).toBe('24 hours');
    expect(postedLabel(3)).toBe('3 days');
    expect(postedLabel(7)).toBe('1 week');
    expect(postedLabel(14)).toBe('2 weeks');
    expect(postedLabel(30)).toBe('1 month');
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
