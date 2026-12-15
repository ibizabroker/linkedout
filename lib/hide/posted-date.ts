export const HOUR_MS = 60 * 60 * 1000;
export const DAY_MS = 24 * HOUR_MS;
export const POSTED_DAY_PRESETS_HOURS = [24, 72, 120, 168, 336, 720] as const;
export const POSTED_HOUR_PRESETS_HOURS = [1, 3, 6, 12, 24] as const;
export const POSTED_MIN_HOURS = 1;
export const POSTED_MAX_HOURS = 365 * 24;
export const POSTED_DEFAULT_HOURS = 168;
export const EARLIEST_PLAUSIBLE_MS = 1e11;

export type PostedLimit = {
  readonly enabled: boolean;
  readonly hours: number;
};

export type StoredPostedRead =
  | { readonly status: 'ready'; readonly limit: PostedLimit }
  | { readonly status: 'unreadable' };

export function offPosted(): PostedLimit {
  return { enabled: false, hours: POSTED_DEFAULT_HOURS };
}

export function isValidHours(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= POSTED_MIN_HOURS &&
    value <= POSTED_MAX_HOURS
  );
}

export function parsePostedDocument(raw: unknown): PostedLimit | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const doc = raw as Record<string, unknown>;
  if (doc.version !== 1 || typeof doc.enabled !== 'boolean' || !isValidHours(doc.hours)) {
    return undefined;
  }
  return { enabled: doc.enabled, hours: doc.hours };
}

export function parseStoredPosted(raw: unknown): StoredPostedRead {
  if (raw === undefined) {
    return { status: 'ready', limit: offPosted() };
  }
  const limit = parsePostedDocument(raw);
  return limit === undefined ? { status: 'unreadable' } : { status: 'ready', limit };
}

export function serializePosted(limit: PostedLimit): {
  readonly version: 1;
  readonly enabled: boolean;
  readonly hours: number;
} {
  return { version: 1, enabled: limit.enabled, hours: limit.hours };
}

export function effectivePosted(read: StoredPostedRead | undefined): PostedLimit {
  return read?.status === 'ready' ? read.limit : offPosted();
}

export function plausibleListingTime(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= EARLIEST_PLAUSIBLE_MS
    ? value
    : undefined;
}

export function postedTooLongAgo(
  postedAt: number | undefined,
  limit: PostedLimit,
  now: number,
): boolean {
  if (!limit.enabled || postedAt === undefined) {
    return false;
  }
  return now - postedAt > limit.hours * HOUR_MS;
}

export function nearestPreset(hours: number, presets: readonly number[]): number {
  let best = presets[0] ?? hours;
  for (const preset of presets) {
    if (Math.abs(preset - hours) < Math.abs(best - hours)) {
      best = preset;
    }
  }
  return best;
}

export function postedDayPreset(hours: number): number {
  return nearestPreset(hours, POSTED_DAY_PRESETS_HOURS);
}

export function postedHourPreset(hours: number): number | undefined {
  return postedDayPreset(hours) === 24
    ? nearestPreset(hours, POSTED_HOUR_PRESETS_HOURS)
    : undefined;
}

const NAMED_PERIODS: Readonly<Record<number, string>> = {
  1: '1 hour',
  24: '1 day',
  168: '1 week',
  336: '2 weeks',
  720: '1 month',
};

export function postedLabel(hours: number): string {
  const named = NAMED_PERIODS[hours];
  if (named !== undefined) {
    return named;
  }
  return hours < 24 || hours % 24 !== 0 ? `${hours} hours` : `${hours / 24} days`;
}

const UNIT_MS = {
  second: 1000,
  minute: 60 * 1000,
  hour: HOUR_MS,
  day: DAY_MS,
  week: 7 * DAY_MS,
  month: 30 * DAY_MS,
  year: 365 * DAY_MS,
} as const;

const RELATIVE_AGE = /^(\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago$/i;

export function relativeAgeMs(text: string): number | undefined {
  const match = RELATIVE_AGE.exec(text.trim());
  if (match === null) {
    return undefined;
  }
  const unit = match[2]?.toLowerCase() as keyof typeof UNIT_MS;
  return Number(match[1]) * UNIT_MS[unit];
}
