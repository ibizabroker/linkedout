import { STATUSES } from './columns.ts';
import type { TrackerRow } from './sheet-grid.ts';

export type SortKey = 'newest' | 'oldest' | 'company' | 'company-desc' | 'updated' | 'status';

export const OTHER_STATUS = '~other';
export const NO_STATUS = '~none';

export type Criteria = {
  readonly query: string;
  readonly status: string;
  readonly workplace: string;
  readonly applied: '' | '7' | '30' | '90';
  readonly sort: SortKey;
};

export const NO_CRITERIA: Criteria = {
  query: '',
  status: '',
  workplace: '',
  applied: '',
  sort: 'newest',
};

export const SORT_LABELS: Readonly<Record<SortKey, string>> = {
  newest: 'Newest applied',
  oldest: 'Oldest applied',
  company: 'Company A to Z',
  'company-desc': 'Company Z to A',
  updated: 'Recently updated',
  status: 'Status',
};

const DAY_MS = 86_400_000;

export function isFiltered(criteria: Criteria): boolean {
  return (
    criteria.query.trim() !== '' ||
    criteria.status !== '' ||
    criteria.workplace !== '' ||
    criteria.applied !== ''
  );
}

function statusKind(status: string): string {
  if (status.trim() === '') {
    return NO_STATUS;
  }
  return (STATUSES as readonly string[]).includes(status) ? status : OTHER_STATUS;
}

function haystack(row: TrackerRow): string {
  return [
    row.identity.company,
    row.identity.title,
    row.location,
    row.workplace,
    row.notes,
    row.status,
    row.appliedVia,
  ]
    .join('\n')
    .toLowerCase();
}

export function matches(row: TrackerRow, criteria: Criteria, now: number): boolean {
  const tokens = criteria.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length > 0) {
    const text = haystack(row);
    if (!tokens.every((token) => text.includes(token))) {
      return false;
    }
  }
  if (criteria.status !== '' && statusKind(row.status) !== criteria.status) {
    return false;
  }
  if (criteria.workplace !== '' && row.workplace !== criteria.workplace) {
    return false;
  }
  if (criteria.applied !== '') {
    return row.appliedAt !== null && row.appliedAt >= now - Number(criteria.applied) * DAY_MS;
  }
  return true;
}

function byTime(a: number | null, b: number | null, direction: 1 | -1): number {
  if (a === b) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  return (a - b) * direction;
}

function updatedKey(row: TrackerRow): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(row.lastUpdate) ? row.lastUpdate : '';
}

function compare(
  sort: SortKey,
): (a: { row: TrackerRow; at: number }, b: { row: TrackerRow; at: number }) => number {
  const newest = (a: { row: TrackerRow; at: number }, b: { row: TrackerRow; at: number }): number =>
    byTime(a.row.appliedAt, b.row.appliedAt, -1) || b.at - a.at;
  const name = (row: TrackerRow): string => row.identity.company.toLowerCase();
  const company =
    (direction: 1 | -1) =>
    (a: { row: TrackerRow; at: number }, b: { row: TrackerRow; at: number }): number => {
      const x = name(a.row);
      const y = name(b.row);
      if (x === y) {
        return newest(a, b);
      }
      if (x === '' || y === '') {
        return x === '' ? 1 : -1;
      }
      return x.localeCompare(y) * direction || newest(a, b);
    };
  switch (sort) {
    case 'newest':
      return newest;
    case 'oldest':
      return (a, b) => byTime(a.row.appliedAt, b.row.appliedAt, 1) || a.at - b.at;
    case 'company':
      return company(1);
    case 'company-desc':
      return company(-1);
    case 'updated':
      return (a, b) => {
        const x = updatedKey(a.row);
        const y = updatedKey(b.row);
        return x === y ? newest(a, b) : x === '' ? 1 : y === '' ? -1 : y.localeCompare(x);
      };
    case 'status':
      return (a, b) => {
        const rank = (row: TrackerRow): number => {
          const at = (STATUSES as readonly string[]).indexOf(row.status);
          return at === -1 ? STATUSES.length : at;
        };
        return rank(a.row) - rank(b.row) || newest(a, b);
      };
    default:
      return unexpected(sort);
  }
}

export function viewRows(
  rows: readonly TrackerRow[],
  criteria: Criteria,
  now: number,
  pinned: ReadonlySet<string> = new Set(),
): readonly TrackerRow[] {
  return rows
    .map((row, at) => ({ row, at }))
    .filter(({ row }) => pinned.has(row.key) || matches(row, criteria, now))
    .sort(compare(criteria.sort))
    .map(({ row }) => row);
}

export function workplaceOptions(rows: readonly TrackerRow[]): readonly string[] {
  return [...new Set(rows.map((row) => row.workplace).filter((value) => value !== ''))].sort(
    (a, b) => a.localeCompare(b),
  );
}

export function statusOptions(rows: readonly TrackerRow[]): readonly {
  readonly value: string;
  readonly label: string;
}[] {
  const present = new Set(rows.map((row) => statusKind(row.status)));
  return [
    ...STATUSES.map((status) => ({ value: status as string, label: status as string })),
    ...(present.has(OTHER_STATUS) ? [{ value: OTHER_STATUS, label: 'Other' }] : []),
    ...(present.has(NO_STATUS) ? [{ value: NO_STATUS, label: 'No status' }] : []),
  ];
}

function unexpected(value: never): never {
  throw new Error(`Unexpected sort: ${String(value)}`);
}

export function appliedLabel(row: TrackerRow, now: number): string {
  if (row.appliedAt === null) {
    return row.identity.appliedOn;
  }
  const sameYear = new Date(row.appliedAt).getFullYear() === new Date(now).getFullYear();
  return new Intl.DateTimeFormat(undefined, {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  }).format(row.appliedAt);
}

export function metaParts(row: TrackerRow, now: number): readonly string[] {
  const applied = appliedLabel(row, now);
  return [
    row.location,
    row.workplace,
    applied === '' ? '' : `Applied ${applied}`,
    row.appliedVia,
    /^\d+$/.test(row.applicants)
      ? `${row.applicants} ${row.applicants === '1' ? 'applicant' : 'applicants'}`
      : '',
    row.reposted.toLowerCase() === 'yes' ? 'Reposted' : '',
  ].filter((part) => part !== '');
}
