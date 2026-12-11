import { parseStats, type StoredStats } from '../stats/cache.ts';
import { STATUSES } from './columns.ts';
import { parseSheet, type CheckResult, type TrackerSheet } from './domain.ts';
import {
  EDIT_FIELDS,
  NOTES_LIMIT,
  identityKey,
  type EditField,
  type JobIdentity,
  type RowEdit,
  type TrackerRow,
} from './sheet-grid.ts';

export const TRACKER_REQUEST = 'linkedout/tracker';

export type TrackerAction =
  | 'connect'
  | 'disconnect'
  | 'recreate'
  | 'reconnect'
  | 'check'
  | 'refresh-stats';

export type ActionReply =
  | { readonly status: 'done'; readonly sheet: TrackerSheet | null }
  | { readonly status: 'cancelled' }
  | { readonly status: 'failed' };

export type StatsReply =
  | { readonly status: 'done'; readonly stats: StoredStats }
  | { readonly status: 'failed' };

export type UserAction = Exclude<TrackerAction, 'check' | 'refresh-stats'>;

const ACTIONS: readonly string[] = [
  'connect',
  'disconnect',
  'recreate',
  'reconnect',
  'check',
  'refresh-stats',
];
const CHECK_RESULTS: readonly string[] = ['ok', 'missing', 'error'];

export type TrackerRequest =
  | { readonly action: TrackerAction }
  | { readonly action: 'read-rows' }
  | { readonly action: 'edit-row'; readonly edit: RowEdit };

export type RowsFailure = 'auth-expired' | 'missing' | 'no-table' | 'error';
export type EditRefusal = 'row-missing' | 'ambiguous' | 'no-column';
export type EditFailure = 'auth-expired' | 'missing' | 'consent' | 'error';

export type RowsReply =
  | {
      readonly status: 'done';
      readonly rows: readonly TrackerRow[];
      readonly editable: readonly EditField[];
      readonly readAt: number;
    }
  | { readonly status: 'failed'; readonly reason: RowsFailure };

export type EditReply =
  | { readonly status: 'done'; readonly value: string; readonly lastUpdate: string | undefined }
  | { readonly status: 'conflict'; readonly current: string }
  | { readonly status: 'refused'; readonly reason: EditRefusal }
  | { readonly status: 'failed'; readonly reason: EditFailure };

const ROWS_FAILURES: readonly string[] = ['auth-expired', 'missing', 'no-table', 'error'];
const EDIT_REFUSALS: readonly string[] = ['row-missing', 'ambiguous', 'no-column'];
const EDIT_FAILURES: readonly string[] = ['auth-expired', 'missing', 'consent', 'error'];

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

function parseIdentity(raw: unknown): JobIdentity | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const { jobId, appliedOn, company, title } = raw;
  return typeof jobId === 'string' &&
    typeof appliedOn === 'string' &&
    typeof company === 'string' &&
    typeof title === 'string'
    ? { jobId, appliedOn, company, title }
    : undefined;
}

function parseEdit(raw: unknown): RowEdit | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const identity = parseIdentity(raw.identity);
  const { field, expected, value } = raw;
  if (
    identity === undefined ||
    typeof field !== 'string' ||
    !(EDIT_FIELDS as readonly string[]).includes(field) ||
    typeof expected !== 'string' ||
    typeof value !== 'string' ||
    value.length > NOTES_LIMIT
  ) {
    return undefined;
  }
  if (field === 'Status' && !(STATUSES as readonly string[]).includes(value)) {
    return undefined;
  }
  return { identity, field: field as EditField, expected, value };
}

export function parseRequest(raw: unknown): TrackerRequest | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const { type, action } = raw;
  if (type !== TRACKER_REQUEST || typeof action !== 'string') {
    return undefined;
  }
  if (action === 'read-rows') {
    return { action };
  }
  if (action === 'edit-row') {
    const edit = parseEdit(raw.edit);
    return edit === undefined ? undefined : { action, edit };
  }
  return ACTIONS.includes(action) ? { action: action as TrackerAction } : undefined;
}

export function parseActionReply(raw: unknown): ActionReply | undefined {
  const status = (raw as { status?: unknown } | null)?.status;
  if (status === 'cancelled' || status === 'failed') {
    return { status };
  }
  if (status !== 'done') {
    return undefined;
  }
  const sheet = (raw as { sheet?: unknown }).sheet;
  if (sheet === null) {
    return { status, sheet: null };
  }
  const parsed = parseSheet(sheet);
  return parsed === null ? undefined : { status, sheet: parsed };
}

export function parseCheckReply(raw: unknown): CheckResult | undefined {
  const status = (raw as { status?: unknown } | null)?.status;
  return typeof status === 'string' && CHECK_RESULTS.includes(status)
    ? (status as CheckResult)
    : undefined;
}

export function parseStatsReply(raw: unknown): StatsReply | undefined {
  const { status, stats } = (raw ?? {}) as { status?: unknown; stats?: unknown };
  if (status === 'failed') {
    return { status };
  }
  const parsed = parseStats(stats);
  return status === 'done' && parsed !== null
    ? { status, stats: { version: 1, ...parsed } }
    : undefined;
}

function parseRow(raw: unknown): TrackerRow | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const identity = parseIdentity(raw.identity);
  const { appliedAt, link, editable } = raw;
  const texts = [
    'location',
    'workplace',
    'appliedVia',
    'applicants',
    'reposted',
    'lastUpdate',
    'status',
    'notes',
  ] as const;
  if (
    identity === undefined ||
    !(appliedAt === null || (typeof appliedAt === 'number' && Number.isFinite(appliedAt))) ||
    !(link === null || (typeof link === 'string' && link.startsWith('https://'))) ||
    typeof editable !== 'boolean' ||
    !texts.every((name) => typeof raw[name] === 'string')
  ) {
    return undefined;
  }
  return {
    key: identityKey(identity),
    identity,
    appliedAt: appliedAt as number | null,
    location: raw.location as string,
    workplace: raw.workplace as string,
    appliedVia: raw.appliedVia as string,
    applicants: raw.applicants as string,
    reposted: raw.reposted as string,
    lastUpdate: raw.lastUpdate as string,
    status: raw.status as string,
    notes: raw.notes as string,
    link: link as string | null,
    editable,
  };
}

export function parseRowsReply(raw: unknown): RowsReply | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  if (raw.status === 'failed') {
    return typeof raw.reason === 'string' && ROWS_FAILURES.includes(raw.reason)
      ? { status: 'failed', reason: raw.reason as RowsFailure }
      : undefined;
  }
  const { rows, editable, readAt } = raw;
  if (
    raw.status !== 'done' ||
    !Array.isArray(rows) ||
    !Array.isArray(editable) ||
    typeof readAt !== 'number' ||
    !Number.isFinite(readAt)
  ) {
    return undefined;
  }
  const parsed = rows.map(parseRow);
  if (
    parsed.some((row) => row === undefined) ||
    !editable.every((field) => (EDIT_FIELDS as readonly unknown[]).includes(field))
  ) {
    return undefined;
  }
  return {
    status: 'done',
    rows: parsed as TrackerRow[],
    editable: editable as EditField[],
    readAt,
  };
}

export function parseEditReply(raw: unknown): EditReply | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  switch (raw.status) {
    case 'done':
      return typeof raw.value === 'string' &&
        (raw.lastUpdate === undefined || typeof raw.lastUpdate === 'string')
        ? { status: 'done', value: raw.value, lastUpdate: raw.lastUpdate }
        : undefined;
    case 'conflict':
      return typeof raw.current === 'string'
        ? { status: 'conflict', current: raw.current }
        : undefined;
    case 'refused':
      return typeof raw.reason === 'string' && EDIT_REFUSALS.includes(raw.reason)
        ? { status: 'refused', reason: raw.reason as EditRefusal }
        : undefined;
    case 'failed':
      return typeof raw.reason === 'string' && EDIT_FAILURES.includes(raw.reason)
        ? { status: 'failed', reason: raw.reason as EditFailure }
        : undefined;
    default:
      return undefined;
  }
}
