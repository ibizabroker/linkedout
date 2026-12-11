export const DAY_MS = 24 * 60 * 60 * 1000;
export const POSTED_STOPS_DAYS = [1, 3, 7, 14, 30] as const;
export const POSTED_MIN_DAYS = 1;
export const POSTED_MAX_DAYS = 365;
export const POSTED_DEFAULT_DAYS = 7;
export const EARLIEST_PLAUSIBLE_MS = 1e11;

export type PostedLimit = {
  readonly enabled: boolean;
  readonly days: number;
};

export type StoredPostedRead =
  | { readonly status: 'ready'; readonly limit: PostedLimit }
  | { readonly status: 'unreadable' };

export function offPosted(): PostedLimit {
  return { enabled: false, days: POSTED_DEFAULT_DAYS };
}

export function isValidDays(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= POSTED_MIN_DAYS &&
    value <= POSTED_MAX_DAYS
  );
}

export function parsePostedDocument(raw: unknown): PostedLimit | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const doc = raw as Record<string, unknown>;
  if (doc.version !== 1 || typeof doc.enabled !== 'boolean' || !isValidDays(doc.days)) {
    return undefined;
  }
  return { enabled: doc.enabled, days: doc.days };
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
  readonly days: number;
} {
  return { version: 1, enabled: limit.enabled, days: limit.days };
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
  return now - postedAt > limit.days * DAY_MS;
}

export function nearestPostedStop(days: number): number {
  let best: number = POSTED_STOPS_DAYS[0];
  for (const stop of POSTED_STOPS_DAYS) {
    if (Math.abs(stop - days) < Math.abs(best - days)) {
      best = stop;
    }
  }
  return best;
}

export function postedStopIndex(days: number): number {
  return POSTED_STOPS_DAYS.indexOf(nearestPostedStop(days) as (typeof POSTED_STOPS_DAYS)[number]);
}

export function postedLabel(days: number): string {
  if (days === 1) {
    return '24 hours';
  }
  if (days === 14) {
    return '2 weeks';
  }
  if (days === 30) {
    return '1 month';
  }
  if (days === 7) {
    return '1 week';
  }
  return `${days} days`;
}

const UNIT_MS = {
  second: 1000,
  minute: 60 * 1000,
  hour: 60 * 60 * 1000,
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
